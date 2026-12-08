import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { Building2, Columns3, Mails, MessageSquareReply, Settings2, SlidersHorizontal } from 'lucide-react'
import { useBoot } from '../CrmProvider'
import { Page } from '../ui/Page'
import { SectionNav, type Section } from '../ui/SectionNav'
import { get } from '../lib/api'
import { listState } from '../ui/setupFacts'
import { AccountTab } from './AccountTab'
import { cannedList, type CannedReply } from './canned'
import type { CustomField } from './customFields'
import type { Pipeline } from './pipelines'
import { CannedTab } from './CannedTab'
import { CANNED_KEY, FIELDS_KEY, PIPELINES_KEY } from './queryKeys'
import { CustomFieldsTab } from './CustomFieldsTab'
import { SETTINGS_TABS, pickTab, type SettingsTab } from './lists'
import { withSection } from './sectionLogic'
import { DealStepsTab } from './DealStepsTab'
import { Tabs } from '../ui/Tabs'
import { PipelinesTab } from './PipelinesTab'
import { TemplatesTab } from '../templates/TemplatesTab'
import { UnsavedProvider, useLeaveGuard } from './unsaved'

const TAB_PARAM = 'tab'
const ID_PREFIX = 'settings-section'
const PANEL_ID = 'settings-panel'

/**
 * Settings (HexaTech CRM; round 2 "structured sections"; owner 2026-12-06 "settings where AI widget mix with crm
 * settings … better logic"): how the CRM itself works, in `?tab=` — the pipelines and why leads are lost, the venue's own
 * fields, the inbox's canned replies, the email templates (round 5: a CRM-only organisation has no full admin to make
 * them in) and the account's pages (Get started links to `?tab=pipelines`). The business profile and the email writer
 * are the AI assistant's page now, the mailbox and the lead forms Integrations' (shell/setupMoves.ts sends the old
 * addresses there). Each section is a tile on a wide screen and takes the page's width. Rights are the server's,
 * mirrored by the bootstrap: canned replies `manage_canned`, pipelines and custom fields `manage_pipelines`, templates
 * `manage_templates`. An editor with unsaved changes is asked about before another section takes its place.
 */
export function SettingsPage() {
  return <UnsavedProvider><Sections /></UnsavedProvider>
}

function Sections() {
  const { t } = useTranslation()
  const boot = useBoot()
  const [params, setParams] = useSearchParams()
  const guard = useLeaveGuard()
  const tab = pickTab(params.get(TAB_PARAM), SETTINGS_TABS, 'pipelines')
  const can = boot.staff.can

  // A section's own open item (the template being edited, `?template=`) does not follow to another section.
  const choose = (next: SettingsTab) => {
    if (next === tab || !guard()) return
    setParams(prev => {
      const updated = withSection(prev, next, 'pipelines', TAB_PARAM, 'template')
      updated.delete('entity')
      return updated
    }, { replace: true })
  }

  const pipelines = useQuery({ queryKey: PIPELINES_KEY, queryFn: () => get<Pipeline[]>('pipelines') })
  const fields = useQuery({ queryKey: FIELDS_KEY, queryFn: () => get<CustomField[]>('custom-fields') })
  const canned = useQuery({ queryKey: CANNED_KEY, queryFn: () => get<{ canned_responses: CannedReply[] }>('chat-inbox-canned') })
  const count = (n: number | undefined, key: string, fallback: string) => n === undefined ? {} : { fact: t(key, fallback, { count: n }), state: listState(n) }

  const sections: Section<SettingsTab>[] = [
    { key: 'pipelines', icon: Columns3, tone: 'progress', title: t('crm.settings.tab.pipelines', 'Pipelines'), caption: t('crm.settings.caption.pipelines', 'The stages of a lead, and why leads are lost.'), ...count(pipelines.data?.length, 'crm.settings.fact.pipelines', 'Pipelines: {{count}}') },
    { key: 'fields', icon: SlidersHorizontal, tone: 'pending', title: t('crm.settings.tab.fields', 'Custom fields'), caption: t('crm.settings.caption.fields', 'Your own fields on leads, contacts and tasks.'), ...(fields.data ? { fact: t('crm.settings.fact.fields', 'Fields: {{count}}', { count: fields.data.length }), state: 'success' as const } : {}) },
    { key: 'canned', icon: MessageSquareReply, tone: 'accent', title: t('crm.settings.tab.canned', 'Canned replies'), caption: t('crm.settings.caption.canned', 'Short answers the team inserts in the inbox.'), ...count(canned.data ? cannedList(canned.data).length : undefined, 'crm.settings.fact.canned', 'Replies: {{count}}') },
    { key: 'templates', icon: Mails, tone: 'ai', title: t('crm.settings.tab.templates', 'Templates'), caption: t('crm.settings.caption.templates', 'Email templates your team sends from a lead.'), fact: t('crm.settings.fact.templates', 'Emails sent from a lead') },
    { key: 'account', icon: Building2, tone: 'neutral', title: t('crm.settings.tab.account', 'Account'), caption: t('crm.settings.caption.account', 'Your team, and your plan.'), fact: t('crm.settings.fact.account', 'Team and plan') },
  ]

  return (
    <Page wide icon={Settings2} title={t('crm.nav.settings', 'Settings')} line={t('crm.settings.line_crm', 'Pipelines, fields, replies and templates: how HexaTech CRM works for your team.')}>
      <SectionNav board label={t('crm.settings.sections', 'Sections')} idPrefix={ID_PREFIX} panelId={PANEL_ID} sections={sections} value={tab} onChange={choose} />
      <div id={PANEL_ID} role="tabpanel" aria-labelledby={`${ID_PREFIX}-${tab}`} className="min-w-0 animate-a-fade" key={tab}>
        {tab === 'canned' && <CannedTab canManage={can.manage_canned} />}
        {tab === 'pipelines' && <div className="space-y-4">
          <Tabs label={t('crm.settings.tab.pipelines', 'Pipelines')} value={params.get('entity') === 'deal' ? 'deal' : 'inquiry'}
            items={[{ key: 'inquiry', label: t('crm.nav.leads', 'Leads') }, { key: 'deal', label: t('crm.nav.deals', 'Deals') }]}
            onChange={entity => { if (guard()) setParams(prev => { const p = new URLSearchParams(prev); p.set('entity', entity); return p }, { replace: true }) }} />
          {params.get('entity') === 'deal' ? <DealStepsTab canManage={can.manage_pipelines} /> : <PipelinesTab canManage={can.manage_pipelines} />}
        </div>}
        {tab === 'fields' && <CustomFieldsTab canManage={can.manage_pipelines} />}
        {tab === 'templates' && <TemplatesTab canManage={can.manage_templates === true} />}
        {tab === 'account' && <AccountTab />}
      </div>
    </Page>
  )
}
