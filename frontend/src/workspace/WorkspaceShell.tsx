import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRightLeft, Users, Clock, CreditCard, Globe, LayoutGrid, LogOut, Menu, PanelLeftClose, PanelLeftOpen, type LucideIcon } from 'lucide-react'
import { useTrialEnd, type ModuleLink } from './lib/useModuleLinks'
import { SUBSCRIBE_PAGE } from './lib/landing'
import { logoutAndRedirect } from '../lib/logout'
import { firstLetter } from './lib/firstLetter'
import { leave } from './lib/leave'
import type { LiveLook } from './lib/look'
import { markShell } from './lib/shellMark'
import { accentStyle, type AccentTokens } from './theme/accent'
import { LanguageSelect } from './ui/LanguageSelect'
import { ThemeSwitch } from './ui/ThemeSwitch'

export interface WorkspaceNavItem {
  to: string
  end: boolean
  icon: LucideIcon
  label: string
  /** What waits there (HexaTech Loyalty's requests): a small count after the label from 1, said with it. */
  count?: number
  /**
   * `false`: not in the phone's top bar, which holds a handful of icons; the area is listed at the top of the phone menu
   * instead (HexaTech Loyalty's eight areas). Unset, the area is in the top bar, as before.
   */
  phone?: boolean
  /**
   * The group the area opens in the side panel (HexaTech CRM: "Conversations", "Sales"…): a small heading before the
   * first area of each group, a rule while the panel is icons only. Unset, no heading — as every workspace had before.
   */
  section?: string
}

/**
 * A workspace's frame, the same for every workspace: an ink side panel that
 * collapses to icons (the organisation's mark, the workspace's own areas,
 * the Light/Dark/Auto switch, the way back to the full admin, the language,
 * the person and Sign out), and a top bar whose middle is the workspace's own
 * (`header`: its organisation line, Find and its main action), with the side
 * panel's secondary area folded into a menu below 1024 px. The root is the
 * token scope: `data-workspace` for the shared Atelier tokens and
 * `data-<workspace>` for the workspace's own rules. It marks
 * <html data-shell="<workspace>"> from the first paint, so the full admin's
 * mood typography stays out.
 */
export function WorkspaceShell({ workspace, look, accent, card, initial, organization, product, person, nav, fullAdmin, moduleLinks, header, overlays, onLeave, onNavigate, variant, railLabel, footer, phoneMenu, crumbs, stickyRail = false, navScroll = false, children }: {
  /** The workspace's name: its root attribute (`data-appointments`) and its <html> mark. */
  workspace: string
  look: LiveLook
  accent: AccentTokens
  /** A post card's fill worked out with the accent (Content, spec 2026-10-21 §3.1); set as --c-card beside it. */
  card?: string
  /** The organisation's mark in the side panel: one letter or one emoji. */
  initial: string
  organization?: string
  /** The line under the organisation in the side panel: the workspace's name. */
  product: string
  /** The signed-in person's name; the avatar draws its first letter. */
  person?: string
  nav: WorkspaceNavItem[]
  /** Where "Full admin" goes, or null where there is no full admin (the Appointments plan). */
  fullAdmin: string | null
  /** On modules (owner 2026-11-02): the other workspaces bought and Plan & products, after where Full admin would be. */
  moduleLinks?: ModuleLink[]
  header: ReactNode
  /** Asked before "Full admin" and Sign out leave the workspace; false stays (unsaved work). */
  onLeave?: () => boolean
  /** Optional workspace-specific guard; absent preserves existing navigation. */
  onNavigate?: (to: string) => boolean
  /** Dialogs drawn over the whole frame (Find, the list of shortcuts). */
  overlays?: ReactNode
  /** Release 7a (spec 2026-10-21 §4), passed by Content only: the side buttons as cards, under a label. */
  variant?: 'cards'
  railLabel?: string
  /** In place of the side panel's foot (theme, Full admin, language, person, collapse). */
  footer?: ReactNode
  /** In place of the phone menu's contents. */
  phoneMenu?: ReactNode
  /** The top bar's start, before the header (Content's breadcrumb). */
  crumbs?: ReactNode
  /**
   * HexaTech CRM round 5 (2026-11-12), passed by the CRM only: the side panel stays in view and, when it is taller than
   * the screen, scrolls by itself (the slim rail only stays: its tooltips are drawn outside it). Without it the panel
   * is part of the page, as before.
   */
  stickyRail?: boolean
  /** Content's viewport rail scrolls navigation alone. Measure overflow so its slim icons get native hover labels
   * while clipped; a nav that fits can keep the existing CSS tips. Other workspaces keep their current behavior. */
  navScroll?: boolean
  children: ReactNode
}) {
  const { t, i18n } = useTranslation()
  // On modules, in a free trial nobody has paid for yet (owner 2026-12-04): the top bar says until when, with the way
  // to the packages; below 1024 px the same line opens the menu. Gone once a card is saved or the trial is over.
  const trialEnd = useTrialEnd()
  const trialUntil = trialEnd === null ? '' : t('workspace.shell.trial_until', { date: new Date(trialEnd).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' }), defaultValue: 'Free trial until {{date}}' })
  const trialPackages = t('workspace.shell.trial_packages', 'See packages')
  // <html data-shell="<workspace>"> keeps the full admin's Branding mood typography out, from the first paint.
  useLayoutEffect(() => markShell(document.documentElement, workspace), [workspace])
  const slim = look.rail === 'slim'
  const navBox = useRef<HTMLElement>(null)
  const [navOverflows, setNavOverflows] = useState(false)
  useLayoutEffect(() => {
    const el = navBox.current
    if (!navScroll || !el) return
    const measure = () => setNavOverflows(el.scrollHeight > el.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  }, [navScroll, nav.length, slim])
  // Areas that live in the phone menu rather than the phone's top bar.
  const offBar = nav.filter(n => n.phone === false)
  const cards = variant === 'cards'
  // Neither exit unloads a page the browser could ask about (Sign out even revokes the session first): the app is asked.
  const signOut = () => { leave(onLeave, () => { void logoutAndRedirect('/login') }) }
  const toFullAdmin = (e: MouseEvent) => { leave(onLeave, () => {}, e) }
  const toArea = (to: string, event: MouseEvent) => { if (onNavigate && !onNavigate(to)) event.preventDefault() }
  const language = (className: string) => <LanguageSelect className={className} />
  const scope = { [`data-${workspace}`]: '' } as Record<string, string>

  return (
    <div data-workspace="" {...scope} data-theme={look.resolved} data-accent-edge={accent.edge ? '' : undefined}
      style={accentStyle(accent, card) as CSSProperties} className="min-h-screen flex bg-a-canvas text-a-text">
      <aside data-rail="" data-rail-size={look.rail} data-rail-variant={cards ? 'cards' : undefined} aria-label={t('workspace.shell.menu', 'Menu')}
        className={`hidden lg:flex ${slim ? 'w-[76px]' : cards ? 'w-60' : 'w-64'} shrink-0 flex-col gap-6 bg-a-side px-3 py-5 text-a-side-text transition-[width] duration-300 ease-out ${stickyRail ? `lg:sticky lg:top-0 lg:h-screen ${slim ? '' : 'lg:overflow-y-auto [scrollbar-width:thin]'}` : ''}`}>
        <div className={`flex min-h-11 items-center gap-3 ${slim ? 'justify-center' : 'px-2'}`}>
          <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-a-accent font-a-display text-lg font-semibold text-a-accent-ink">{initial}</span>
          <div className={slim ? 'sr-only' : 'min-w-0'}>
            <div className="truncate text-[15px] font-semibold leading-tight">{organization}</div>
            <div className="truncate text-xs text-a-side-text-2">{product}</div>
          </div>
        </div>
        {cards && railLabel && !slim && <p className="-mb-4 px-2 font-a-mono text-xs uppercase tracking-[0.14em] text-a-side-text-2">{railLabel}</p>}
        <nav ref={navBox} data-nav-scroll={navScroll ? '' : undefined} data-nav-overflow={navScroll && navOverflows ? '' : undefined}
          className={cards ? 'space-y-2' : 'space-y-1'}>
          {nav.map(({ to, end, icon: Icon, label, count, section }, index) => (
            <Fragment key={to}>
            {section && section !== nav[index - 1]?.section && (
              slim
                ? <div aria-hidden data-nav-section="" className="mx-3 !mt-3 border-t border-a-side-2" />
                : <p data-nav-section="" className="!mt-4 px-3 pb-0.5 font-a-mono text-[12px] uppercase tracking-[0.12em] text-a-side-text-2">{section}</p>
            )}
            <NavLink to={to} end={end} onClick={event => toArea(to, event)} data-tip={slim ? label : undefined}
              title={navScroll && slim && navOverflows ? label : undefined}
              className={({ isActive }) => cards
                // The owner's mockup: each area a card; the current one filled with the brand (spec 2026-10-21 §4.1).
                ? `relative flex min-h-11 items-center gap-3 rounded-[10px] border px-3 text-sm font-medium transition-colors ${slim ? 'justify-center' : ''} ${isActive ? 'border-transparent bg-linear-to-br from-a-accent to-a-accent-deep text-a-accent-ink shadow-a-sm' : 'border-a-side-2 bg-a-side-2 text-a-side-text-2 hover:text-a-side-text'}`
                : `relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${slim ? 'justify-center' : ''} ${isActive ? 'bg-a-side-2 text-a-side-text' : 'text-a-side-text-2 hover:bg-a-side-2/60 hover:text-a-side-text'}`}>
              {({ isActive }) => (
                <>
                  <Icon size={18} aria-hidden className="shrink-0" />
                  <span className={slim ? 'sr-only' : 'truncate'}>{label}</span>
                  {count !== undefined && count > 0 && (
                    // On the current area's brand-filled card the pill takes the card's own ink (the 3:1 rule of the accent).
                    <span data-nav-count="" className={`${slim ? 'absolute right-1.5 top-1 min-w-4 px-1 leading-4' : 'ml-auto min-w-5 px-1.5 leading-5'} rounded-full text-center text-xs font-semibold ${isActive && cards ? 'bg-a-accent-ink/20 text-a-accent-ink' : 'bg-a-accent text-a-accent-ink'}`}>
                      {count}
                    </span>
                  )}
                  {isActive && !slim && !cards && !(count !== undefined && count > 0) && <span aria-hidden className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-a-accent-rail" />}
                </>
              )}
            </NavLink>
            </Fragment>
          ))}
        </nav>
        {footer ?? <div className="mt-auto space-y-2 border-t border-a-side-2 pt-4">
          <ThemeSwitch value={look.theme} onChange={look.setTheme} vertical={slim} />
          {fullAdmin !== null && (
            <Link to={fullAdmin} onClick={toFullAdmin} data-tip={slim ? t('workspace.shell.full_admin', 'Full admin') : undefined}
              className={`relative flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm text-a-side-text-2 transition-colors hover:bg-a-side-2/60 hover:text-a-side-text ${slim ? 'justify-center' : ''}`}>
              <LayoutGrid size={16} aria-hidden className="shrink-0" /><span className={slim ? 'sr-only' : ''}>{t('workspace.shell.full_admin', 'Full admin')}</span>
            </Link>
          )}
          {moduleLinks?.map(link => (
            <Link key={link.to} to={link.to} onClick={toFullAdmin} data-tip={slim ? link.label : undefined} data-module-link=""
              className={`relative flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm text-a-side-text-2 transition-colors hover:bg-a-side-2/60 hover:text-a-side-text ${slim ? 'justify-center' : ''}`}>
              {link.to === '/account/products' ? <CreditCard size={16} aria-hidden className="shrink-0" /> : link.to === '/account/team' ? <Users size={16} aria-hidden className="shrink-0" /> : <ArrowRightLeft size={16} aria-hidden className="shrink-0" />}
              <span className={slim ? 'sr-only' : ''}>{link.label}</span>
            </Link>
          ))}
          {!slim && <div className="px-1">{language('w-full rounded-lg bg-a-side-2 text-a-side-text text-sm px-2 py-1.5 border border-a-side-2')}</div>}
          {/* Slim: a globe with the real picker laid over it, transparent. The select keeps its "Language" name and opens on click and on the keyboard; its own focus ring is invisible at zero opacity, so the wrapper draws one. The opened list is drawn from the select's own colours, not the wrapper's, hence the explicit bg and text. */}
          {slim && (
            <div data-tip={t('workspace.shell.language', 'Language')}
              className="relative flex min-h-10 items-center justify-center rounded-xl text-a-side-text-2 transition-colors hover:bg-a-side-2/60 hover:text-a-side-text has-focus-visible:ring-2 has-focus-visible:ring-a-side-text">
              <Globe size={16} aria-hidden />
              {language('absolute inset-0 h-full w-full cursor-pointer opacity-0 bg-a-side-2 text-a-side-text')}
            </div>
          )}
          <div className={`flex items-center gap-2 px-1 ${slim ? 'justify-center' : ''}`}>
            <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-a-side-2 text-xs font-semibold">{firstLetter(person, '')}</span>
            <span className={slim ? 'sr-only' : 'min-w-0 flex-1 truncate text-xs text-a-side-text-2'}>{person}</span>
            {!slim && (
              <button type="button" onClick={signOut} className="rounded-lg p-2 text-a-side-text-2 hover:text-a-side-text" aria-label={t('workspace.shell.sign_out', 'Sign out')}>
                <LogOut size={16} aria-hidden />
              </button>
            )}
          </div>
          {slim && (
            <button type="button" onClick={signOut} data-tip={t('workspace.shell.sign_out', 'Sign out')}
              className="relative flex min-h-10 w-full items-center justify-center rounded-xl text-a-side-text-2 hover:bg-a-side-2/60 hover:text-a-side-text">
              <LogOut size={16} aria-hidden /><span className="sr-only">{t('workspace.shell.sign_out', 'Sign out')}</span>
            </button>
          )}
          <button type="button" onClick={() => look.setRail(slim ? 'full' : 'slim')} aria-expanded={!slim}
            data-tip={slim ? t('workspace.shell.expand', 'Expand menu') : undefined}
            className={`relative flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-sm text-a-side-text-2 transition-colors hover:bg-a-side-2/60 hover:text-a-side-text ${slim ? 'justify-center' : ''}`}>
            {slim ? <PanelLeftOpen size={16} aria-hidden /> : <PanelLeftClose size={16} aria-hidden />}
            <span className={slim ? 'sr-only' : ''}>{slim ? t('workspace.shell.expand', 'Expand menu') : t('workspace.shell.collapse', 'Collapse menu')}</span>
          </button>
        </div>}
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 shrink-0 flex items-center gap-3 px-4 lg:px-6 bg-a-canvas border-b border-a-border">
          <nav className="flex lg:hidden items-center gap-1" aria-label={t('workspace.shell.menu', 'Menu')}>
            {nav.filter(n => n.phone !== false).map(({ to, end, icon: Icon, label }) => (
              <NavLink key={to} to={to} end={end} onClick={event => toArea(to, event)} aria-label={label}
                className={({ isActive }) => `rounded-lg p-2 ${isActive ? 'bg-a-surface-2 text-a-text' : 'text-a-text-2'}`}>
                <Icon size={18} aria-hidden />
              </NavLink>
            ))}
          </nav>
          {crumbs}
          {header}
          {trialEnd !== null && (
            <Link to={SUBSCRIBE_PAGE} onClick={toFullAdmin} data-trial-notice="" aria-label={`${trialUntil}. ${trialPackages}`}
              className="hidden min-h-9 min-w-0 items-center gap-2 rounded-full border border-a-border bg-a-surface px-3 text-sm text-a-text-2 shadow-a-sm transition-colors hover:text-a-text lg:inline-flex">
              <Clock size={14} aria-hidden className="shrink-0" />
              <span className="truncate">{trialUntil}</span>
              <span className="hidden shrink-0 font-medium text-a-accent-text underline underline-offset-2 xl:inline">{trialPackages}</span>
            </Link>
          )}
          {/* Below the width of the rail, what the rail's secondary area holds lives here. */}
          <details className="relative lg:hidden">
            <summary className="list-none cursor-pointer rounded-lg p-2 text-a-text-2 hover:text-a-text [&::-webkit-details-marker]:hidden" aria-label={t('workspace.shell.menu', 'Menu')}>
              <Menu size={18} aria-hidden />
            </summary>
            {/* As wide as what it holds (the theme switch is longer in Russian), at least 14rem, never past the screen. */}
            <div className="absolute right-0 top-full z-40 mt-2 w-max min-w-56 max-w-[calc(100vw-2rem)] animate-a-pop space-y-1 rounded-lg border border-a-border bg-a-surface p-2 shadow-lg">
              {trialEnd !== null && (
                <Link to={SUBSCRIBE_PAGE} onClick={toFullAdmin} data-trial-notice="" className="flex items-center gap-3 rounded-lg bg-a-surface-2 px-2 py-2 text-sm text-a-text">
                  <Clock size={16} aria-hidden className="shrink-0" />
                  <span>{trialUntil} · <span className="font-medium text-a-accent-text underline underline-offset-2">{trialPackages}</span></span>
                </Link>
              )}
              {offBar.length > 0 && (
                <nav data-phone-areas="" aria-label={t('workspace.shell.more_areas', 'More areas')} className="space-y-1 border-b border-a-border pb-1">
                  {offBar.map(({ to, end, icon: Icon, label }) => (
                    // The menu stays open across a move inside the workspace unless it closes itself.
                    <NavLink key={to} to={to} end={end} onClick={e => { toArea(to, e); if (!e.defaultPrevented) e.currentTarget.closest('details')?.removeAttribute('open') }}
                      className={({ isActive }) => `flex items-center gap-3 rounded-lg px-2 py-2 text-sm text-a-text hover:bg-a-surface-2 ${isActive ? 'bg-a-surface-2 font-medium' : ''}`}>
                      <Icon size={16} aria-hidden /> {label}
                    </NavLink>
                  ))}
                </nav>
              )}
              {phoneMenu ?? <>
              <div className="px-2 py-1 text-xs text-a-text-2 wrap-break-word">{person}</div>
              <div className="px-1 pb-1"><ThemeSwitch value={look.theme} onChange={look.setTheme} tone="surface" /></div>
              {fullAdmin !== null && (
                <Link to={fullAdmin} onClick={toFullAdmin} className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm text-a-text hover:bg-a-surface-2">
                  <LayoutGrid size={16} aria-hidden /> {t('workspace.shell.full_admin', 'Full admin')}
                </Link>
              )}
              {moduleLinks?.map(link => (
                <Link key={link.to} to={link.to} onClick={toFullAdmin} data-module-link="" className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm text-a-text hover:bg-a-surface-2">
                  {link.to === '/account/products' ? <CreditCard size={16} aria-hidden /> : link.to === '/account/team' ? <Users size={16} aria-hidden /> : <ArrowRightLeft size={16} aria-hidden />} {link.label}
                </Link>
              ))}
              <div className="px-2 py-1">
                {language('w-full rounded-md border border-a-border bg-a-surface px-2 py-1.5 text-sm text-a-text')}
              </div>
              <button type="button" onClick={signOut} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-sm text-a-text hover:bg-a-surface-2">
                <LogOut size={16} aria-hidden /> {t('workspace.shell.sign_out', 'Sign out')}
              </button>
              </>}
            </div>
          </details>
        </header>
        {children}
      </div>
      {overlays}
    </div>
  )
}
