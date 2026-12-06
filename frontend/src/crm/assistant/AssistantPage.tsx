import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpen, Bot, FlaskConical, Gauge, GraduationCap, Mail, MessagesSquare, Store } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { useBoot } from '../CrmProvider'
import { crmApi, get } from '../lib/api'
import { AiUsageTab } from '../integrations/AiUsageTab'
import { INTEGRATION_KEYS, integrationsApi } from '../integrations/integrationsApi'
import { ProfileEditor } from '../sales/ProfileEditor'
import { useEmailLessons, useEmailSettings, useSalesProfile } from '../sales/profileQueries'
import { changedFromDefault } from '../sales/emailSettingsLogic'
import { countedKeys, progress } from '../sales/salesProfile'
import { pickPart, withPart, withSection } from '../settings/sectionLogic'
import { UnsavedProvider, useLeaveGuard } from '../settings/unsaved'
import { Page } from '../ui/Page'
import { FeatureLocked } from '../ui/QueryState'
import { SectionNav, type Section } from '../ui/SectionNav'
import { usageFact } from '../ui/setupFacts'
import { BehaviourTab } from './BehaviourTab'
import { EmailRepliesTab } from './EmailRepliesTab'
import { readList } from './knowledge'
import { KnowledgeTab } from './KnowledgeTab'
import {
  BEHAVIOUR_PARTS, CHAT_SECTIONS, EMAIL_PARTS, KNOWLEDGE_PARTS, assistantTabsFor, pickTab,
  type AssistantTab, type BehaviourPart, type EmailPart, type KnowledgePart,
} from './lists'
import { BEHAVIOUR_KEY, GAPS_KEY, KNOWLEDGE_KEY } from './queries'
import { TeachTab } from './TeachTab'
import { TryTab } from './TryTab'
import type { BehaviourConfig, KnowledgeItem, KnowledgeList } from './types'

const TAB_PARAM = 'tab'
const ID_PREFIX = 'assistant-section'
const PANEL_ID = 'assistant-panel'

/**
 * The AI assistant (HexaTech CRM). Owner 2026-12-06 ("settings where AI widget mix with crm settings, AI assistant,
 * chat widget … better logic"): one page for everything the AI knows and writes, in sections in `?tab=` — what it knows
 * (the brand's business profile, which the chat and the email writer both read, and the knowledge answers), how it
 * replies (in the website chat: who it is, how it talks, its rules, the hand-over and the model; in customer emails:
 * the email writer's settings and its lessons), what to improve (answers rated wrong, a test chat) and what it costs.
 * On a wide screen each section is a tile saying how far it is. The chat's sections need the plan's chatbot and say so;
 * the profile and the email writer do not. Rights are the server's, mirrored by the bootstrap: the chat's `manage_bot`,
 * the profile, the email writer and the spend `manage_integrations`. An unsaved edit is asked about before another
 * section takes its place.
 */
export function AssistantPage() {
  return <UnsavedProvider><Sections /></UnsavedProvider>
}

function Sections() {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const guard = useLeaveGuard()
  const [params, setParams] = useSearchParams()
  const can = boot.staff.can
  const canSeeUsage = can.manage_integrations === true
  const tabs = assistantTabsFor(canSeeUsage)
  const tab = pickTab(params.get(TAB_PARAM), tabs, tabs[0])
  const canManage = can.manage_bot
  const locked = !boot.features.chatbot

  const gaps = useQuery({ queryKey: GAPS_KEY, queryFn: crmApi.botGaps, enabled: !locked, staleTime: 30_000 })
  const behaviour = useQuery({ queryKey: BEHAVIOUR_KEY, queryFn: () => get<BehaviourConfig>('chatbot-config/behavior'), enabled: !locked })
  const answers = useQuery({ queryKey: [...KNOWLEDGE_KEY, 'items'], queryFn: () => get<KnowledgeItem[] | KnowledgeList>('knowledge/items?controls=1'), enabled: !locked })
  const usage = useQuery({ queryKey: INTEGRATION_KEYS.ai, queryFn: integrationsApi.aiUsage, enabled: canSeeUsage, refetchInterval: 60_000 })
  const profile = useSalesProfile().query.data
  const settings = useEmailSettings().query.data
  const lessons = useEmailLessons().query.data
  const answerCount = useMemo(() => answers.data ? readList(answers.data).items.length : null, [answers.data])

  const choose = (next: AssistantTab) => {
    if (next === tab || !guard()) return
    setParams(prev => withSection(prev, next, tabs[0], TAB_PARAM), { replace: true })
  }
  const choosePart = (keys: readonly string[]) => (next: string) => {
    if (!guard()) return
    setParams(prev => withPart(prev, keys, next), { replace: true })
  }
  const behaviourPart = pickPart(params.get('part'), BEHAVIOUR_PARTS)
  const knowledgePart = pickPart(params.get('part'), KNOWLEDGE_PARTS)
  const emailPart = pickPart(params.get('part'), EMAIL_PARTS)

  const filled = profile ? progress(profile, null, countedKeys(profile, boot.features.chatbot)) : null
  const changed = settings ? changedFromDefault(settings.settings, settings.defaults) : null
  const answering = behaviour.data ? behaviour.data.is_active !== false : null
  const toFix = gaps.data?.length ?? null
  const notInPlan = { fact: t('crm.assistant.fact.not_in_plan', 'Not in your plan'), state: 'neutral' as const }
  const spend = usage.data ? usageFact(usage.data.budget) : null

  const all: Record<AssistantTab, Section<AssistantTab>> = {
    business: {
      key: 'business', icon: Store, tone: 'accent', title: t('crm.assistant.tab.business', 'Business profile'),
      caption: t('crm.assistant.caption.business', 'What your business is and offers: the chat and the email writer both answer from it.'),
      ...(filled ? { fact: t('crm.assistant.fact.filled', '{{filled}} of {{total}} filled', { filled: filled.filled, total: filled.total }), state: filled.filled >= filled.total ? 'success' : 'pending' } : {}),
    },
    knowledge: {
      key: 'knowledge', icon: BookOpen, tone: 'progress', title: t('crm.assistant.tab.knowledge', 'Knowledge'),
      caption: t('crm.assistant.caption.knowledge', 'The answers and documents it answers from.'),
      ...(locked ? notInPlan : answerCount !== null ? { fact: t('crm.assistant.fact.answers', 'Answers: {{count}}', { count: answerCount }), state: answerCount > 0 ? 'success' : 'pending' } : {}),
    },
    chat: {
      key: 'chat', icon: MessagesSquare, tone: 'ai', title: t('crm.assistant.tab.chat', 'Chat replies'),
      caption: t('crm.assistant.caption.chat', 'Who it is in the website chat, how it talks, its rules and when it hands over.'),
      ...(locked ? notInPlan : answering !== null ? { fact: answering ? t('crm.assistant.state_on', 'Answering visitors') : t('crm.assistant.state_off', 'Switched off'), state: answering ? 'success' : 'neutral' } : {}),
    },
    email: {
      key: 'email', icon: Mail, tone: 'pending', title: t('crm.assistant.tab.email', 'Email replies'),
      caption: t('crm.assistant.caption.email', 'How the AI drafts your customer emails, and what it learned from your corrections.'),
      ...(changed !== null ? {
        fact: [
          changed === 0 ? t('crm.assistant.fact.defaults', 'Default settings') : t('crm.assistant.fact.changed', 'Changed: {{count}}', { count: changed }),
          lessons ? t('crm.assistant.fact.lessons', 'Rules: {{count}}', { count: lessons.lessons.length }) : null,
        ].filter(Boolean).join(' · '),
        state: 'success',
      } : {}),
    },
    teach: {
      key: 'teach', icon: GraduationCap, tone: 'danger', title: t('crm.assistant.tab.teach', 'Answers to fix'),
      caption: t('crm.assistant.caption.teach', 'Answers your team rated wrong in the inbox.'), badge: gaps.data?.length,
      ...(locked ? notInPlan : toFix !== null ? (toFix > 0
        ? { fact: t('crm.assistant.fact.to_fix', 'To fix: {{count}}', { count: toFix }), state: 'pending' }
        : { fact: t('crm.assistant.fact.none_to_fix', 'Nothing to fix'), state: 'success' }) : {}),
    },
    try: {
      key: 'try', icon: FlaskConical, tone: 'neutral', title: t('crm.assistant.tab.try', 'Try it'),
      caption: t('crm.assistant.caption.try', 'Chat with it before your visitors do.'),
      ...(locked ? notInPlan : { fact: t('crm.assistant.fact.try', 'A test chat, never saved') }),
    },
    usage: {
      key: 'usage', icon: Gauge, tone: 'success', title: t('crm.assistant.tab.usage', 'Usage'),
      caption: t('crm.integrations.caption.ai', "This month's AI spend against your plan's allowance."),
      ...(spend ? { fact: spend.percent === null ? t('crm.assistant.fact.no_limit', 'No monthly limit') : t('crm.assistant.fact.used', '{{percent}}% of the allowance', { percent: spend.percent.toLocaleString(i18n.language) }), state: spend.state } : {}),
    },
  }
  const chatLocked = locked && CHAT_SECTIONS.includes(tab)

  return (
    <Page icon={Bot} title={t('crm.nav.assistant', 'AI assistant')}
      line={t('crm.assistant.line_all', 'Everything the AI knows and writes: your business, its answers, its chat and email replies, and what it costs.')}
      actions={!locked && canManage && tab !== 'try' ? (
        <Button variant="secondary" size="sm" onClick={() => choose('try')}><FlaskConical size={15} aria-hidden /><span className="sr-only sm:not-sr-only">{t('crm.assistant.try_it', 'Try the assistant')}</span></Button>
      ) : undefined}>
      <SectionNav board label={t('crm.assistant.sections', 'Sections')} idPrefix={ID_PREFIX} panelId={PANEL_ID} sections={tabs.map(key => all[key])} value={tab} onChange={choose} />
      <div id={PANEL_ID} role="tabpanel" aria-labelledby={`${ID_PREFIX}-${tab}`} className="min-w-0 animate-a-fade" key={tab}>
        {chatLocked ? <FeatureLocked /> : (
          <>
            {tab === 'business' && <ProfileEditor canEdit={can.manage_integrations === true} />}
            {tab === 'knowledge' && <KnowledgeTab canManage={canManage} part={knowledgePart} onPart={choosePart(KNOWLEDGE_PARTS) as (next: KnowledgePart) => void} />}
            {tab === 'chat' && <BehaviourTab canManage={canManage} part={behaviourPart} onPart={choosePart(BEHAVIOUR_PARTS) as (next: BehaviourPart) => void} />}
            {tab === 'email' && <EmailRepliesTab canEdit={can.manage_integrations === true} part={emailPart} onPart={choosePart(EMAIL_PARTS) as (next: EmailPart) => void} />}
            {tab === 'teach' && <TeachTab gaps={gaps} canManage={canManage} />}
            {tab === 'try' && <TryTab canManage={canManage} assistantName={behaviour.data?.assistant_name ?? null} />}
            {tab === 'usage' && <AiUsageTab />}
          </>
        )}
      </div>
    </Page>
  )
}
