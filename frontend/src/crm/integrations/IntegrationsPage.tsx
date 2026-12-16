import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ClipboardList, KeyRound, Mail, Mailbox, MessagesSquare, Plug } from 'lucide-react'
import { useBoot } from '../CrmProvider'
import { get } from '../lib/api'
import { MailConnectionCard, useMailConnection } from '../mail/MailConnectionCard'
import { stateOf } from '../mail/mailConnectionLogic'
import { LeadFormsTab } from '../settings/LeadFormsTab'
import { Connections } from '../marketing/Connections'
import { LEAD_FORMS_KEY } from '../settings/queryKeys'
import type { LeadFormSummary } from '../settings/leadForms'
import { mailboxMark } from '../settings/lists'
import { UnsavedProvider, useLeaveGuard } from '../settings/unsaved'
import { Page } from '../ui/Page'
import { SectionNav, type Section } from '../ui/SectionNav'
import { listState } from '../ui/setupFacts'
import { ChannelsTab } from './ChannelsTab'
import { EmailTab } from './EmailTab'
import { INTEGRATION_KEYS, integrationsApi } from './integrationsApi'
import { pickTab, tabsFor, withTab, type IntegrationsTab } from './integrationsLogic'
import { LeadIntakeTab } from './LeadIntakeTab'

const ID_PREFIX = 'integrations-section'
const PANEL_ID = 'integrations-panel'

/**
 * Integrations (HexaTech CRM round 5, 2026-11-12; owner 2026-12-06 "better logic"): everything that connects the CRM to
 * the outside, as sections in `?tab=`, each a tile with its state on a wide screen — the mailbox a brand's customer
 * email is read from, the name and reply-to on the emails we send, the Messenger pages the inbox shows, the lead forms
 * for the website and the API tokens for sending leads in. Who may see and change what is the server's (AccessMap); the
 * bootstrap's `staff.can.manage_integrations` only hides what a staff member would be refused: they see the mailbox and
 * the sender, read only, and work the lead forms.
 */
export function IntegrationsPage() {
  return <UnsavedProvider><Sections /></UnsavedProvider>
}

function Sections() {
  const { t } = useTranslation()
  const boot = useBoot()
  const guard = useLeaveGuard()
  const [params, setParams] = useSearchParams()
  const canManage = boot.staff.can.manage_integrations === true
  const allowed = tabsFor(canManage)
  const tab = pickTab(params.get('tab'), allowed)
  const choose = (next: IntegrationsTab) => {
    if (next === tab || !guard()) return
    setParams(prev => withTab(prev, next, allowed[0]), { replace: true })
  }

  const mailbox = useMailConnection().query.data
  const mail = useQuery({ queryKey: INTEGRATION_KEYS.mail, queryFn: integrationsApi.mail })
  const accounts = useQuery({ queryKey: INTEGRATION_KEYS.messenger, queryFn: integrationsApi.messengerAccounts, enabled: canManage })
  const forms = useQuery({ queryKey: LEAD_FORMS_KEY, queryFn: () => get<LeadFormSummary[]>('lead-forms') })
  const tokens = useQuery({ queryKey: INTEGRATION_KEYS.tokens, queryFn: integrationsApi.tokens, enabled: canManage })

  const mark = mailbox ? mailboxMark(stateOf(mailbox)) : null
  const live = accounts.data ? accounts.data.filter(a => a.status === 'active').length : null
  const sender = mail.data ? (mail.data.identity.from_name || mail.data.identity.from_address) : null

  const all: Record<IntegrationsTab, Section<IntegrationsTab>> = {
    marketing: { key:'marketing', icon:Plug, tone:'accent', title:t('crm.marketing.connections'), caption:t('crm.marketing.sites_note') },
    mailbox: {
      key: 'mailbox', icon: Mailbox, tone: 'progress', title: t('crm.mail.connection.title'),
      caption: t('crm.integrations.caption.mailbox', 'The mailbox your customer emails are read from, for each brand.'),
      ...(mark ? { fact: t(`crm.mail.connection.state.${mark.word}`), state: mark.tone } : mailbox ? { fact: t('crm.integrations.fact.mailbox_off', 'Not in your plan'), state: 'neutral' as const } : {}),
    },
    email: {
      key: 'email', icon: Mail, tone: 'accent', title: t('crm.integrations.tab.sender', 'Email sender'),
      caption: t('crm.integrations.caption.email', 'The name and reply-to address on the emails you send.'),
      ...(sender ? { fact: sender, state: 'success' as const } : {}),
    },
    channels: {
      key: 'channels', icon: MessagesSquare, tone: 'success', title: t('crm.integrations.tab.channels', 'Channels'),
      caption: t('crm.integrations.caption.channels', 'Facebook Messenger pages and other channels for the inbox.'),
      ...(live !== null ? { fact: t('crm.integrations.fact.connected', 'Connected: {{count}}', { count: live }), state: live > 0 ? 'success' as const : 'neutral' as const } : {}),
    },
    forms: {
      key: 'forms', icon: ClipboardList, tone: 'pending', title: t('crm.settings.tab.forms', 'Lead forms'),
      caption: t('crm.settings.caption.forms', 'Forms on your website that send you leads.'),
      ...(forms.data ? { fact: t('crm.integrations.fact.forms', 'Forms: {{count}}', { count: forms.data.length }), state: listState(forms.data.length) } : {}),
    },
    leads: {
      key: 'leads', icon: KeyRound, tone: 'ai', title: t('crm.integrations.tab.api', 'Lead API'),
      caption: t('crm.integrations.caption.leads', 'API tokens and the guide for sending leads in from your website or another system.'),
      ...(tokens.data ? { fact: t('crm.integrations.fact.tokens', 'Tokens: {{count}}', { count: tokens.data.data.length }), state: tokens.data.data.length > 0 ? 'success' as const : 'neutral' as const } : {}),
    },
  }

  return (
    <Page icon={Plug} title={t('crm.nav.integrations', 'Integrations')}
      line={t('crm.integrations.line_all', 'Your mailbox, the sender of your emails, messaging channels, and the ways leads come in.')}>
      {allowed.length > 1 && (
        <SectionNav board label={t('crm.integrations.sections', 'Sections')} idPrefix={ID_PREFIX} panelId={PANEL_ID}
          sections={allowed.map(key => all[key])} value={tab} onChange={choose} />
      )}
      <div id={PANEL_ID} role={allowed.length > 1 ? 'tabpanel' : undefined} aria-labelledby={allowed.length > 1 ? `${ID_PREFIX}-${tab}` : undefined}
        className="min-w-0 animate-a-fade" key={tab}>
        {tab === 'mailbox' && <MailConnectionCard canEdit={canManage} zone={boot.venue.timezone} />}
        {tab === 'marketing' && <Connections />}
        {tab === 'email' && <EmailTab />}
        {tab === 'channels' && <ChannelsTab />}
        {tab === 'forms' && <LeadFormsTab />}
        {tab === 'leads' && <LeadIntakeTab />}
      </div>
    </Page>
  )
}
