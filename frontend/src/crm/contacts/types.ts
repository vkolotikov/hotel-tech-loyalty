/**
 * What the full admin's contact endpoints answer (App\Http\Controllers\Api\V1\Admin\GuestController,
 * GuestMergeController, CorporateAccountController). Only the fields HexaTech CRM shows are typed; the loyalty ones
 * (member, tier, points) are left out on purpose: an organisation on the CRM module has no programme.
 */

/** Laravel's paginator, as `->paginate()` answers it. */
export interface Paginated<T> {
  data: T[]
  current_page: number
  last_page: number
  total: number
  per_page: number
}

/** One row of `guests` (GET guests, GET guests/{id}). */
export interface Guest {
  id: number
  full_name: string
  first_name: string | null
  last_name: string | null
  salutation?: string | null
  email: string | null
  phone: string | null
  mobile: string | null
  company: string | null
  position_title: string | null
  website?: string | null
  country: string | null
  city: string | null
  address?: string | null
  postal_code?: string | null
  nationality?: string | null
  preferred_language?: string | null
  guest_type?: string | null
  vip_level?: string | null
  /** The organisation's own fields (Settings → Fields), by key. */
  custom_data?: Record<string, unknown> | null
  lead_source: string | null
  owner_name: string | null
  lifecycle_status: string | null
  importance: string | null
  notes?: string | null
  last_activity_at?: string | null
  created_at: string | null
  updated_at?: string | null
  tags?: GuestTag[]
}

/** GET guests/facets: the values that exist in this organisation, for the filters. */
export interface Facets {
  country: string[]
  nationality: string[]
  lead_source: string[]
  owner_name: string[]
  loyalty_tier: string[]
  /** Round 5: the guest types the contacts hold (older servers leave it out). */
  guest_type?: string[]
}

/** GET guests/tags. */
export interface GuestTag {
  id: number
  name: string
  color?: string | null
}

/** GET guests/segments: a saved set of the list's filters. */
export interface Segment {
  id: number
  name: string
  filters: Record<string, unknown> | unknown[] | null
}

/** GET guests/{id}/activities: one line of a contact's timeline. */
export interface GuestActivity {
  id: number
  type: string
  description: string
  performed_by: string | null
  created_at: string | null
}

/** GET guests/{id}/inquiries: one of a contact's leads. */
export interface GuestLead {
  id: number
  status: string | null
  inquiry_type: string | null
  source: string | null
  total_value: string | number | null
  next_task_type: string | null
  next_task_due: string | null
  next_task_completed?: boolean
  created_at: string | null
}

/**
 * GET guests/{id}/delete-impact: what goes with a contact (round 2: what the database really does). The leads,
 * reservations and timeline go with the contact, and the leads' tasks with them; the leads' chats stay in the inbox,
 * unlinked; a venue booking naming the contact blocks the delete.
 */
export interface DeleteImpact {
  inquiries: number
  reservations: number
  activities: number
  lead_tasks?: number
  chats?: number
  venue_bookings?: number
  /** The count keys deleted with the contact, and those kept (unlinked). */
  removes?: string[]
  kept?: string[]
  blocked?: boolean
}

/** One pair of GET guests/duplicates: the older row is suggested as the one kept. */
export interface DuplicatePair {
  reason: 'shared_email' | 'shared_phone' | 'shared_name_context' | string
  winner: DuplicateGuest
  loser: DuplicateGuest
}

export interface DuplicateGuest {
  id: number
  full_name: string | null
  email: string | null
  phone: string | null
  mobile: string | null
  company: string | null
  city: string | null
  country: string | null
  lifecycle_status: string | null
  created_at: string | null
  last_activity_at: string | null
}

/** One row of GET corporate-accounts. */
export interface Company {
  id: number
  company_name: string
  industry: string | null
  tax_id: string | null
  billing_address: string | null
  billing_email: string | null
  contact_person: string | null
  contact_email: string | null
  contact_phone: string | null
  account_manager: string | null
  contract_start: string | null
  contract_end: string | null
  payment_terms: string | null
  credit_limit: string | number | null
  discount_percentage?: string | number | null
  /** A hotel's: the negotiated room rate, its kind, and the room nights a year it aims for. */
  negotiated_rate?: string | number | null
  rate_type?: string | null
  annual_room_nights_target?: number | null
  status: string | null
  notes: string | null
  custom_data?: Record<string, unknown> | null
  created_at?: string | null
}

/** GET corporate-accounts/{id}: the row with its vitals and latest leads. */
export interface CompanyDetail extends Company {
  inquiries_count?: number
  reservations_count?: number
  ltv?: {
    confirmed_revenue?: number
    open_pipeline_value: number
    open_pipeline_count: number
    outstanding?: number
    credit_pct?: number | null
    last_contact_at: string | null
    renewal_soon: boolean
  }
  recent_inquiries?: {
    id: number
    guest_name: string | null
    inquiry_type: string | null
    total_value: string | number | null
    status: string | null
    created_at: string | null
  }[]
}
