import { useTranslation } from 'react-i18next'
import { GraduationCap, MailSearch, SlidersHorizontal } from 'lucide-react'
import { EmailLearningCard } from '../sales/EmailLearningCard'
import { EmailLessonsCard } from '../sales/EmailLessonsCard'
import { EmailSettingsCard } from '../sales/EmailSettingsCard'
import { changedFromDefault } from '../sales/emailSettingsLogic'
import { useEmailLessons, useEmailSettings } from '../sales/profileQueries'
import { SectionedForm, type FormPart } from '../settings/formKit'
import type { EmailPart } from './lists'

/**
 * Email replies (owner 2026-12-06: the email assistant beside the chat's, on the AI's page): how the writer drafts a
 * brand's customer emails (`crm/email-settings`, EmailSettingsCard) and the rules it was taught from the team's
 * corrections (`crm/email-lessons`) and a manager's review of sent mail, in `?part=` with how far each is beside its name — Default or how many
 * settings changed, how many rules. A manager's who manages integrations, as before the move.
 */
export function EmailRepliesTab({ canEdit, part, onPart }: { canEdit: boolean; part: EmailPart; onPart: (next: EmailPart) => void }) {
  const { t } = useTranslation()
  const settings = useEmailSettings().query.data
  const lessons = useEmailLessons().query.data
  const changed = settings ? changedFromDefault(settings.settings, settings.defaults) : null
  const parts: FormPart<EmailPart>[] = [
    {
      key: 'settings', icon: SlidersHorizontal, tone: 'ai', title: t('crm.sales.email_settings.title'),
      badge: changed === null ? undefined : changed === 0 ? t('crm.sales.email_settings.default_badge') : changed,
    },
    ...(canEdit ? [{ key: 'learning' as const, icon: MailSearch, tone: 'progress' as const, title: t('crm.learning.title') }] : []),
    { key: 'lessons', icon: GraduationCap, tone: 'pending', title: t('crm.sales.lessons.part'), badge: lessons?.lessons.length },
  ]
  if (!canEdit && part === 'learning') part = 'settings'
  return (
    <SectionedForm label={t('crm.assistant.tab.email', 'Email replies')} idPrefix="assistant-email" parts={parts} value={part} onChange={onPart} next={false} roomy>
      {part === 'settings' && <EmailSettingsCard canEdit={canEdit} />}
      {part === 'learning' && canEdit && <EmailLearningCard onLessons={() => onPart('lessons')} />}
      {part === 'lessons' && <EmailLessonsCard canEdit={canEdit} />}
    </SectionedForm>
  )
}
