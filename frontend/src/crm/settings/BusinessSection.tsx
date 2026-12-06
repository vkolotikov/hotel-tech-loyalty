import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { GraduationCap, Mailbox, SlidersHorizontal, Store } from 'lucide-react'
import { useBoot } from '../CrmProvider'
import { MailConnectionCard, useMailConnection } from '../mail/MailConnectionCard'
import { stateOf } from '../mail/mailConnectionLogic'
import { EmailLessonsCard } from '../sales/EmailLessonsCard'
import { EmailSettingsCard } from '../sales/EmailSettingsCard'
import { changedFromDefault } from '../sales/emailSettingsLogic'
import { ProfileEditor } from '../sales/ProfileEditor'
import { useEmailLessons, useEmailSettings, useSalesProfile } from '../sales/profileQueries'
import { countedKeys, progress } from '../sales/salesProfile'
import { SectionedForm, type FormPart } from './formKit'
import { BUSINESS_PARTS, mailboxMark, type BusinessPart } from './lists'
import { pickPart, withPart } from './sectionLogic'
import { useLeaveGuard } from './unsaved'

const PART_PARAM = 'part'

/**
 * Settings, "Business & email" (round 6, owner 2026-12-05: "easier to understand"): what was four cards under one
 * another is four parts in `?part=`, each with how far it is beside its name — the business profile (16/16), the email
 * assistant's settings (Default, or how many were changed), what the writer learned (how many rules) and the brand's
 * mailbox (a dot: connected or not). The figures are the parts' own reads, shared through the query cache. Leaving a
 * part that holds unsaved changes asks first.
 */
export function BusinessSection({ canEdit, zone }: { canEdit: boolean; zone: string }) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const guard = useLeaveGuard()
  const boot = useBoot()
  const part = pickPart(params.get(PART_PARAM), BUSINESS_PARTS)
  const profile = useSalesProfile().query.data
  const settings = useEmailSettings().query.data
  const lessons = useEmailLessons().query.data
  const mailbox = useMailConnection().query.data

  const filled = profile ? progress(profile, null, countedKeys(profile, boot.features.chatbot)) : null
  const changed = settings ? changedFromDefault(settings.settings, settings.defaults) : null
  const mark = mailbox ? mailboxMark(stateOf(mailbox)) : null
  const parts: FormPart<BusinessPart>[] = [
    { key: 'profile', icon: Store, tone: 'accent', title: t('crm.sales.profile.title'), badge: filled ? `${filled.filled}/${filled.total}` : undefined },
    {
      key: 'email', icon: SlidersHorizontal, tone: 'ai', title: t('crm.sales.email_settings.title'),
      badge: changed === null ? undefined : changed === 0 ? t('crm.sales.email_settings.default_badge') : changed,
    },
    { key: 'lessons', icon: GraduationCap, tone: 'pending', title: t('crm.sales.lessons.part'), badge: lessons?.lessons.length },
    {
      key: 'mailbox', icon: Mailbox, tone: 'progress', title: t('crm.mail.connection.title'),
      state: mark ? { tone: mark.tone, label: t(`crm.mail.connection.state.${mark.word}`) } : undefined,
    },
  ]
  const choose = (next: BusinessPart) => {
    if (next === part || !guard()) return
    setParams(prev => withPart(prev, BUSINESS_PARTS, next, PART_PARAM), { replace: true })
  }

  return (
    <SectionedForm label={t('crm.settings.tab.business')} idPrefix="business-part" parts={parts} value={part} onChange={choose} next={false} roomy>
      {part === 'profile' && <ProfileEditor canEdit={canEdit} />}
      {part === 'email' && <EmailSettingsCard canEdit={canEdit} />}
      {part === 'lessons' && <EmailLessonsCard canEdit={canEdit} />}
      {part === 'mailbox' && <MailConnectionCard canEdit={canEdit} zone={zone} />}
    </SectionedForm>
  )
}
