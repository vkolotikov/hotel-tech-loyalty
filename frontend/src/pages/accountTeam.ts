/** Team (/account/team, owner 2026-11-02): the decisions of the page, pure so they are tested without a browser. */

export interface TeamMember {
  id: number
  name: string | null
  email: string | null
  role: string
  loyalty_scan_only?: boolean
  is_active: boolean
  last_login_at: string | null
  invite_expires_at: string | null
  is_me: boolean
}

/** GET /v1/admin/team, the part this page reads. */
export interface TeamList {
  staff: TeamMember[]
  roles: string[]
}

/** The roles an invitation offers here: the server's, without Owner (owners are made by HexaTech). */
export function inviteRoles(roles: string[]): string[] {
  return roles.filter(r => r === 'manager' || r === 'staff')
}

/**
 * How a member stands: switched off; invited (never signed in, the invitation still open); waiting (never signed in and
 * no open invitation: it expired, or the account came from billing) or active. A waiting member read as "active" until
 * 2026-12-02, which hid "Send again" from the very people who needed a new invitation.
 */
export function memberState(member: Pick<TeamMember, 'is_active' | 'last_login_at' | 'invite_expires_at'> & { is_me?: boolean }): 'off' | 'invited' | 'waiting' | 'active' {
  if (!member.is_active) return 'off'
  // Whoever reads this page is signed in, whatever their row says (an owner who registered never "signed in").
  if (member.last_login_at || member.is_me) return 'active'
  return member.invite_expires_at ? 'invited' : 'waiting'
}

/** Whether "Send again" is offered: to anyone who has not signed in yet. */
export function canResend(state: ReturnType<typeof memberState>): boolean {
  return state === 'invited' || state === 'waiting'
}

/**
 * What an invitation or a resend answered: the server says `email_sent: false` when the invitation is saved but its
 * email could not be sent. Both Team screens said "sent" whatever the answer was (2026-12-02).
 */
export function emailWentOut(answer: unknown): boolean {
  return (answer as { email_sent?: unknown } | null | undefined)?.email_sent !== false
}
