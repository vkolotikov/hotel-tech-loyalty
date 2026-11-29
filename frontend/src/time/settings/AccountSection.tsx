import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, CalendarClock, Palette, Users, UsersRound, type LucideIcon } from 'lucide-react'
import { FULL_ADMIN } from '../lib/links'
import { TONE_CHIP, type Tone } from '../ui/tones'

/**
 * Account: where the rest of the planner's set-up lives — each person's hours, days, break and skills on Team & skills,
 * and the full admin's own Planner (its industry presets, employee preferences and reports) and Team (invitations and
 * roles). The Time Planner is the Enterprise plan's, so its organisations are full customers with a full admin.
 */
export function AccountSection() {
  const { t } = useTranslation()
  return (
    <div className="space-y-2">
      <AccountLink to="/time/team" icon={Users} tone="accent" title={t('time.nav.team', 'Team & skills')}
        line={t('time.settings.account.team_line', 'Each person’s own hours, working days, break, skills and what they know.')} />
      <AccountLink to={FULL_ADMIN} icon={CalendarClock} tone="progress" title={t('time.settings.account.planner', 'The full admin’s Planner')}
        line={t('time.settings.account.planner_line', 'Industry presets, employee preferences and the planner’s own reports.')} />
      <AccountLink to="/settings?tab=team" icon={UsersRound} tone="success" title={t('time.settings.account.admin_team', 'The full admin’s Team')}
        line={t('time.settings.account.admin_team_line', 'Invite colleagues, give them roles, switch someone off.')} />
      <p className="flex items-center gap-2 px-1 pt-1 text-xs text-a-text-2">
        <Palette size={14} aria-hidden className="shrink-0" />{t('time.settings.account.look', 'Your look (light or dark) and language are in the menu under your name.')}
      </p>
    </div>
  )
}

/** One way out of the planner's settings: its icon, its name and an arrow; what is there is the tooltip. */
function AccountLink({ to, icon: Icon, tone, title, line }: { to: string; icon: LucideIcon; tone: Tone; title: string; line: string }) {
  return (
    <Link to={to} title={line}
      className="group flex min-h-14 items-center gap-3 rounded-2xl border border-a-border bg-a-surface px-4 py-2.5 shadow-a-sm transition-colors hover:border-a-accent/50 focus-visible:outline-2 focus-visible:outline-a-accent">
      <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${TONE_CHIP[tone]}`}><Icon size={17} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-a-text">{title}</span>
        <span className="sr-only">{line}</span>
      </span>
      <ArrowRight size={16} aria-hidden className="shrink-0 text-a-text-2 transition-transform group-hover:translate-x-0.5" />
    </Link>
  )
}
