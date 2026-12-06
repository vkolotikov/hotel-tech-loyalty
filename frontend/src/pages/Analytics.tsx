import { useState, lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { reportingValue } from '../crm/lib/format'
import { LIGHT_CHART, lightChartChrome, useDataInk, useIsLight } from '../theme/hx'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

// The deep chatbot analytics view used to live as a tab inside
// /chatbot-setup. Moved here so all analytics live under one roof.
const ChatbotAnalytics = lazy(() => import('./ChatbotAnalytics').then(m => ({ default: m.ChatbotAnalytics })))
// CRM sales reporting (funnel / forecast / lost-reasons / owner board /
// company LTV). Previously /reports — moved into the Leads tab here.
const Reports = lazy(() => import('./Reports').then(m => ({ default: m.Reports })))
// Planner / team-ops analytics — the full interactive Stats surface from
// /planner, embedded here so operations reporting lives with the rest of
// analytics. Gated on the `time_management` entitlement by the caller.
const PlannerStatsPanel = lazy(() => import('../components/PlannerStatsPanel'))
import toast from 'react-hot-toast'
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  ComposedChart, Line, RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis
} from 'recharts'
import { api } from '../lib/api'
import { triggerExport } from '../lib/crmSettings'
import { Card } from '../components/ui/Card'
import { useAuthStore } from '../stores/authStore'
import { useSubscription } from '../hooks/useSubscription'
import { DesktopOnlyBanner } from '../components/DesktopOnlyBanner'
import { Link } from 'react-router-dom'
import {
  Users, Award, TrendingUp, DollarSign, Download, Activity,
  ArrowUpRight, ArrowDownRight, Clock, Target, PieChart as PieIcon,
  BarChart3, Zap, Hotel, AlertTriangle, Briefcase, MapPin, Globe, UserCheck,
  TrendingDown, MoveRight, ChevronRight, Mail, MessageCircle, Package,
  Sparkles, CreditCard, Settings2, PlayCircle, PackageCheck, CheckCircle2,
  Eye, Bot, ClipboardList, Timer,
} from 'lucide-react'

const TIER_COLORS = ['#CD7F32', '#C0C0C0', '#FFD700', '#6B6B6B', '#00BCD4']
const CHART_TOOLTIP = { backgroundColor: '#1a1a2e', border: '1px solid #2e2e50', borderRadius: 10, color: '#fff' }
const CHART_LABEL = { color: '#8e8e93' }

/**
 * Chart chrome: this file's dark constants for Glass and Classic, LIGHT_CHART
 * in Clean light. Tooltip items, legend words and pie labels come from the
 * shared lightChartChrome (series colours are too pale as text on paper).
 */
function chartChrome(light: boolean) {
  const lc = lightChartChrome(light)
  return light
    ? {
        grid: LIGHT_CHART.grid, gridAlt: LIGHT_CHART.grid, tick: LIGHT_CHART.tick, tickDim: LIGHT_CHART.tick, tick2: LIGHT_CHART.tick, label: { color: LIGHT_CHART.tick },
        tip: { ...lc.tooltipStyle, borderRadius: 10 },
        cursor: LIGHT_CHART.cursor, legend: { color: LIGHT_CHART.tooltipText }, itemStyle: lc.itemStyle,
        legendText: lc.legendFormatter, pieLabel: lc.pieLabel,
      }
    : {
        grid: '#2c2c2c', gridAlt: '#2e2e50', tick: '#8e8e93', tickDim: '#636366', tick2: '#e5e7eb', label: CHART_LABEL,
        tip: CHART_TOOLTIP, cursor: 'rgba(255,255,255,0.04)', legend: { color: '#fff' }, legendText: undefined, itemStyle: undefined,
        pieLabel: lc.pieLabel,
      }
}
const PIE_COLORS = ['#3b82f6', '#f59e0b', '#8b5cf6', '#ec4899', '#32d74b', '#636366', '#06b6d4', '#ef4444']

const POINTS_RANGES = [
  { labelKey: 'days_7', days: 7 },
  { labelKey: 'days_30', days: 30 },
  { labelKey: 'days_90', days: 90 },
  { labelKey: 'days_180', days: 180 },
  { labelKey: 'year_1', days: 365 },
] as const

const BOOKING_RANGES = [
  { labelKey: 'd7', days: 7 },
  { labelKey: 'd14', days: 14 },
  { labelKey: 'd30', days: 30 },
  { labelKey: 'd90', days: 90 },
] as const

const GROWTH_RANGES = [
  { labelKey: 'm6', months: 6 },
  { labelKey: 'm12', months: 12 },
  { labelKey: 'm24', months: 24 },
] as const

const CRM_PERIOD_OPTIONS = [
  { labelKey: 'weeks_2', value: 'days14' },
  { labelKey: 'weeks_6', value: 'weeks6' },
  { labelKey: 'months_6', value: 'months6' },
  { labelKey: 'months_12', value: 'months12' },
] as const

// CRM Pipeline tab dropped — its content (funnel, forecast, lost-reason
// breakdown, owner board, company LTV) is fully covered by Reports
// embedded inside the Leads tab.
// Members + Points & Rewards merged into a single "Loyalty" tab (the
// tab id stays 'members' to avoid breaking saved selections; only the
// label changes).
type ActiveTab = 'overview' | 'planner' | 'marketing' | 'chat' | 'leads' | 'deals' | 'members' | 'bookings' | 'venues'

// Shared channel meta — keep in sync with AnalyticsService::categorizeChannel.
// 'Unknown' is the honest bucket for visitors whose Referer header was
// stripped (Google paid traffic without auto-tagging enabled, browsers with
// strict privacy policies, app-to-browser, bookmarks, typed URLs). Pre-fix
// these were silently labeled "Direct" — misleading.
const CHANNEL_META: Record<string, { label: string; color: string }> = {
  google_search: { label: 'Google Search', color: '#4285F4' },
  google_ads:    { label: 'Google Ads',    color: '#34A853' },
  facebook:      { label: 'Facebook',      color: '#1877F2' },
  instagram:     { label: 'Instagram',     color: '#E1306C' },
  tiktok:        { label: 'TikTok',        color: '#69C9D0' },
  email:         { label: 'Email',         color: '#f59e0b' },
  direct:        { label: 'Direct',        color: '#22d3ee' },
  referral:      { label: 'Referral',      color: '#a855f7' },
  unknown:       { label: 'Unknown',       color: '#6b7280' },
}
const channelLabel = (key: string) => CHANNEL_META[key]?.label ?? key
const channelColor = (key: string) => CHANNEL_META[key]?.color ?? '#636366'

// Configurable date range — drives the 3 new channel-attribution panels.
const CHANNEL_RANGES = [
  { label: '7d', days: 7 },
  { label: '30d', days: 30 },
  { label: '90d', days: 90 },
  { label: '6m', days: 180 },
  { label: '1y', days: 365 },
] as const

// Small inline wrapper for the channel-attribution panels. The shared Card
// component doesn't accept title/icon (it's just a div), and the existing
// in-page pattern repeats the same header markup inside each card. This
// local helper centralises that so the new panels stay consistent.
function SectionCard({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-dark-surface rounded-xl border border-dark-border p-5">
      <div className="flex items-center gap-2 mb-4">
        <div className="inline-flex p-1.5 rounded-md bg-primary-500/15 text-primary-400">{icon}</div>
        <h3 className="text-sm font-semibold text-white">{title}</h3>
      </div>
      {children}
    </div>
  )
}

export function Analytics() {
  const { t, i18n } = useTranslation()
  const light = useIsLight()
  const ink = useDataInk()
  const CH = chartChrome(light)
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview')
  const [pointsDays, setPointsDays] = useState(30)
  const [bookingDays, setBookingDays] = useState(30)
  const [growthMonths, setGrowthMonths] = useState(12)
  const [crmPeriod, setCrmPeriod] = useState('months6')
  const [atRiskDays, setAtRiskDays] = useState(60)
  const [cohortMonths, setCohortMonths] = useState(6)
  // Channel-attribution range — shared across Marketing tab + chat sub-panel
  // + booking source sub-panel. Defaults to 30 days; configurable via chips.
  const [channelDays, setChannelDays] = useState(30)
  const [tierMoveDays, setTierMoveDays] = useState(90)

  // Phase 6.x — gate the 10 hotel-only Analytics endpoints client-side
  // so they don't fire 422 industry_mismatch responses on every Analytics
  // page open for non-hotel orgs. The server gate (Phase 6's
  // requireHotel()) still defends the data; this gate stops the noise
  // (React Query error toasts, broken empty charts, wasted requests).
  const userIndustry = useAuthStore(s => s.user?.industry)
  const isHotelIndustry = !userIndustry || userIndustry === 'hotel'

  // Planner (Time Management) is an Enterprise-gated module — /planner/*
  // routes 402 for non-entitled orgs. Gate the Planner tab + the overview
  // ops-KPI fetch client-side so we never fire a request that pops the
  // upgrade modal from a background analytics load.
  const { hasFeature } = useSubscription()
  const canPlanner = hasFeature('time_management')

  // Loyalty queries
  const { data: overview } = useQuery({
    queryKey: ['analytics-overview'],
    queryFn: () => api.get('/v1/admin/analytics/overview').then(r => r.data),
  })

  const { data: pointsData } = useQuery({
    queryKey: ['analytics-points', pointsDays],
    queryFn: () => api.get(`/v1/admin/analytics/points?days=${pointsDays}`).then(r => r.data),
  })

  const { data: cohortRetention } = useQuery({
    queryKey: ['analytics-cohort-retention', cohortMonths],
    queryFn: () => api.get(`/v1/admin/analytics/cohort-retention?months=${cohortMonths}`).then(r => r.data),
    enabled: activeTab === 'members',
  })

  const { data: atRiskMembers } = useQuery({
    queryKey: ['analytics-at-risk', atRiskDays],
    queryFn: () => api.get(`/v1/admin/analytics/at-risk-members?days=${atRiskDays}&limit=25`).then(r => r.data),
    enabled: activeTab === 'members',
  })

  const { data: tierMovement } = useQuery({
    queryKey: ['analytics-tier-movement', tierMoveDays],
    queryFn: () => api.get(`/v1/admin/analytics/tier-movement?days=${tierMoveDays}`).then(r => r.data),
    enabled: activeTab === 'members',
  })

  const { data: memberGrowth } = useQuery({
    queryKey: ['analytics-member-growth', growthMonths],
    queryFn: () => api.get(`/v1/admin/analytics/member-growth?months=${growthMonths}`).then(r => r.data),
  })

  const { data: revenue } = useQuery({
    queryKey: ['analytics-revenue'],
    queryFn: () => api.get('/v1/admin/analytics/revenue').then(r => r.data),
    enabled: isHotelIndustry,
  })

  const { data: revenueTrend } = useQuery({
    queryKey: ['analytics-revenue-trend'],
    queryFn: () => api.get('/v1/admin/analytics/revenue-trend?months=12').then(r => r.data),
    enabled: isHotelIndustry,
  })

  const { data: bookingTrends } = useQuery({
    queryKey: ['analytics-booking-trends', bookingDays],
    queryFn: () => api.get(`/v1/admin/analytics/booking-trends?days=${bookingDays}`).then(r => r.data),
    enabled: isHotelIndustry,
  })

  const { data: engagement } = useQuery({
    queryKey: ['analytics-engagement'],
    queryFn: () => api.get('/v1/admin/analytics/engagement').then(r => r.data),
  })

  const { data: pointsDist } = useQuery({
    queryKey: ['analytics-points-distribution'],
    queryFn: () => api.get('/v1/admin/analytics/points-distribution').then(r => r.data),
  })

  const { data: redemptionTrend } = useQuery({
    queryKey: ['analytics-redemption-trend'],
    queryFn: () => api.get('/v1/admin/analytics/redemption-trend?months=12').then(r => r.data),
  })

  const { data: bookingMetrics } = useQuery({
    queryKey: ['analytics-booking-metrics'],
    queryFn: () => api.get('/v1/admin/analytics/booking-metrics?months=12').then(r => r.data),
    enabled: isHotelIndustry,
  })

  // Hotel ops KPIs (occupancy, ADR, RevPAR) — the standard hospitality
  // revenue-management triad. Computed off PMS booking_mirror, prorated
  // for stays that straddle the window.
  const { data: hotelOps } = useQuery<any>({
    queryKey: ['analytics-hotel-ops', bookingDays],
    queryFn: () => api.get(`/v1/admin/analytics/hotel-ops?days=${bookingDays}`).then(r => r.data),
    enabled: isHotelIndustry,
  })

  // CRM Pipeline tab was dropped. The queries it fed
  // (inquiryFunnel, crmTrends, inquiryPipeline, bookingChannels,
  // revenueComparison, revByProperty) are gone with it — the same data
  // now lives in /reports embedded under the Leads tab.

  const { data: expiryForecast } = useQuery({
    queryKey: ['analytics-expiry-forecast'],
    queryFn: () => api.get('/v1/admin/analytics/expiry-forecast?months=6').then(r => r.data),
  })

  const { data: occupancy } = useQuery({
    queryKey: ['analytics-occupancy', crmPeriod],
    queryFn: () => api.get(`/v1/admin/analytics/occupancy?period=${crmPeriod}`).then(r => r.data),
    enabled: activeTab === 'venues' && isHotelIndustry,
  })

  const { data: vipDist } = useQuery({
    queryKey: ['analytics-vip-dist'],
    queryFn: () => api.get('/v1/admin/analytics/vip-distribution').then(r => r.data),
    enabled: activeTab === 'venues',
  })

  const { data: nationality } = useQuery({
    queryKey: ['analytics-nationality'],
    queryFn: () => api.get('/v1/admin/analytics/nationality').then(r => r.data),
    enabled: activeTab === 'venues',
  })

  const { data: venueUtil } = useQuery({
    queryKey: ['analytics-venue-util'],
    queryFn: () => api.get('/v1/admin/analytics/venue-utilization').then(r => r.data),
    enabled: activeTab === 'venues',
  })

  // revByProperty was only used by the dropped Pipeline tab.

  const qc = useQueryClient()

  // Per-user opt-in for the daily loyalty digest email (mirrors the
  // engagement-digest pattern but lives on its own pref so admins
  // can opt in/out independently).
  const { data: prefs } = useQuery<{ wants_loyalty_digest: boolean }>({
    queryKey: ['me', 'preferences'],
    queryFn: () => api.get('/v1/admin/me/preferences').then(r => r.data),
    staleTime: 60_000,
  })
  const setLoyaltyDigest = useMutation({
    mutationFn: (enabled: boolean) => api.put('/v1/admin/me/preferences', { wants_loyalty_digest: enabled }),
    onSuccess: (_d, enabled) => {
      qc.invalidateQueries({ queryKey: ['me', 'preferences'] })
      toast.success(enabled ? t('analytics.digest_toast_on', 'Loyalty digest turned on') : t('analytics.digest_toast_off', 'Loyalty digest turned off'))
    },
    onError: () => toast.error(t('analytics.digest_toast_error', 'Failed to update preference')),
  })

  const kpis = overview?.kpis
  const tierDist = overview?.tier_distribution ?? []

  const tabs: { id: ActiveTab; label: string; icon: any }[] = ([
    { id: 'overview',  label: t('analytics.tabs.overview', 'Overview'),  icon: <BarChart3 size={15} /> },
    { id: 'planner',   label: t('analytics.tabs.planner', 'Planner'),    icon: <ClipboardList size={15} /> },
    { id: 'marketing', label: t('analytics.tabs.marketing', 'Marketing'), icon: <Target size={15} /> },
    { id: 'chat',      label: t('analytics.tabs.chat', 'Chat'),           icon: <MessageCircle size={15} /> },
    { id: 'leads',    label: t('analytics.tabs.leads', 'Leads'),       icon: <Briefcase size={15} /> },
    { id: 'deals',    label: t('analytics.tabs.deals', 'Deals'),       icon: <Package size={15} /> },
    { id: 'members',  label: t('analytics.tabs.loyalty', 'Loyalty'),   icon: <Award size={15} /> },
    { id: 'bookings', label: t('analytics.tabs.bookings', 'Bookings & Revenue'), icon: <Hotel size={15} /> },
    { id: 'venues',   label: t('analytics.tabs.venues', 'Venues & Guests'), icon: <MapPin size={15} /> },
  ] as { id: ActiveTab; label: string; icon: any }[])
    // Planner is Enterprise-only — drop the tab when the org isn't entitled.
    .filter(tab => tab.id !== 'planner' || canPlanner)

  // Lazy-fetch the data behind each operational page's stats so the
  // analytics tab can render them without each operational page also
  // showing the same numbers. enabled: keeps these queries idle until
  // the user opens the relevant tab.
  // chat KPIs query removed — the 4 ops tiles are no longer rendered
  // on the Chat tab. Engagement page still polls /engagement/kpis
  // directly if needed.
  const { data: leadsKpis } = useQuery<any>({
    queryKey: ['analytics-leads-kpis'],
    queryFn: () => api.get('/v1/admin/inquiries/kpis').then(r => r.data),
    enabled: activeTab === 'leads',
  })
  // Deeper Leads analytics — win rate by source, avg deal value by
  // source + owner, activity-volume leaderboard. Tab-gated.
  const { data: leadsDeep } = useQuery<any>({
    queryKey: ['analytics-leads-deep'],
    queryFn: () => api.get('/v1/admin/analytics/leads-deep?days=30').then(r => r.data),
    enabled: activeTab === 'leads',
  })
  // Per-KPI trend + previous-period totals so the 4 Overview cards
  // can render an inline sparkline + delta-vs-previous chip.
  const { data: overviewTrends } = useQuery<any>({
    queryKey: ['analytics-overview-trends'],
    queryFn: () => api.get('/v1/admin/analytics/overview-trends?days=30').then(r => r.data),
    enabled: activeTab === 'overview',
  })
  // Team-operations KPIs for the Overview strip — this-month planner stats.
  // Reuses the /planner/stats endpoint; entitlement-gated so non-Enterprise
  // orgs never fire it (would 402 + pop the upgrade modal).
  // Local first-of-month (not toISOString, which shifts to the previous
  // month's last day for UTC+ zones — the whole EU customer base).
  const _pOvMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  const plannerOverviewFrom = `${_pOvMonth.getFullYear()}-${String(_pOvMonth.getMonth() + 1).padStart(2, '0')}-01`
  const { data: plannerOverview } = useQuery<any>({
    queryKey: ['analytics-planner-overview', plannerOverviewFrom],
    queryFn: () => api.get('/v1/admin/planner/stats', { params: { from: plannerOverviewFrom } }).then(r => r.data),
    enabled: activeTab === 'overview' && canPlanner,
  })
  const { data: dealsKpis } = useQuery<any>({
    queryKey: ['analytics-deals-kpis'],
    queryFn: () => api.get('/v1/admin/deals/kpis').then(r => r.data),
    enabled: activeTab === 'deals',
  })
  // Deeper deals analytics — revenue trend, stage distribution, top
  // customers, cycle time, stuck deals.
  const { data: dealsAnalytics } = useQuery<any>({
    queryKey: ['analytics-deals-analytics'],
    queryFn: () => api.get('/v1/admin/deals/analytics?days=30').then(r => r.data),
    enabled: activeTab === 'deals',
  })
  // AI cost trend query removed — the card was dropped from the Chat
  // tab. Same data still lives at Settings → AI Usage.

  // Channel attribution queries (2026-06-12). All three reuse the same
  // `channelDays` range chip so switching range refetches all of them.
  const { data: marketingData } = useQuery<any>({
    queryKey: ['analytics-marketing-channels', channelDays],
    queryFn: () => api.get(`/v1/admin/analytics/marketing-channels?days=${channelDays}`).then(r => r.data),
    enabled: activeTab === 'marketing',
  })
  const { data: chatChannelData } = useQuery<any>({
    queryKey: ['analytics-chat-channel-insights', channelDays],
    queryFn: () => api.get(`/v1/admin/analytics/chat-channel-insights?days=${channelDays}`).then(r => r.data),
    enabled: activeTab === 'chat',
  })
  const { data: bookingSourceData } = useQuery<any>({
    queryKey: ['analytics-booking-source-performance', channelDays],
    queryFn: () => api.get(`/v1/admin/analytics/booking-source-performance?days=${channelDays}`).then(r => r.data),
    enabled: activeTab === 'bookings',
  })

  return (
    <div className="space-y-6">
      <DesktopOnlyBanner pageKey="analytics" message="Analytics charts and dense tables are best viewed on a desktop or tablet. On mobile, charts may require horizontal scrolling." />

      {/* Phase 6.x — non-hotel orgs get a one-line explainer that hotel-
          shaped widgets are intentionally hidden. The loyalty side
          (members, points, engagement, etc.) still works for them. */}
      {!isHotelIndustry && (
        <div className="rounded-xl bg-amber-500/6 border border-amber-500/30 p-4 flex items-start gap-3">
          <AlertTriangle size={18} className="text-amber-400 mt-0.5 shrink-0" />
          <div className="flex-1 text-sm">
            <div className="font-semibold text-amber-200 mb-0.5">
              Hotel-specific analytics are hidden on this workspace
            </div>
            <div className="text-amber-100/80">
              Occupancy, ADR, RevPAR, room revenue and PMS booking charts only apply to hotel orgs.
              Member growth, points distribution, engagement and CRM analytics still work below.
              Per-industry analytics widgets land in a later ship.
            </div>
          </div>
        </div>
      )}
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">{t('analytics.title', 'Analytics')}</h1>
          <p className="text-sm text-t-secondary mt-1">{t('analytics.subtitle', 'Deep dive into loyalty & CRM performance')}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setLoyaltyDigest.mutate(!prefs?.wants_loyalty_digest)}
            disabled={setLoyaltyDigest.isPending}
            title={prefs?.wants_loyalty_digest
              ? t('analytics.digest_on_title', 'Daily loyalty digest is on. Click to turn off.')
              : t('analytics.digest_off_title', 'Get a morning email at 8am local time with yesterday\'s loyalty numbers + at-risk members. Click to enable.')}
            className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs transition-colors ${
              prefs?.wants_loyalty_digest
                ? 'bg-blue-500/10 border border-blue-500/40 text-blue-400'
                : 'bg-dark-surface border border-dark-border text-t-secondary hover:text-white'
            }`}
          >
            <Mail size={13} />
            {prefs?.wants_loyalty_digest ? t('analytics.digest_on', 'Daily digest on') : t('analytics.digest_off', 'Daily digest')}
          </button>
          <button
            onClick={() => triggerExport('/v1/admin/analytics/export')}
            className="flex items-center gap-2 bg-dark-surface border border-dark-border text-hx-e0e0e0 px-4 py-2 rounded-lg text-sm font-semibold hover:bg-dark-surface2 transition-colors"
          >
            <Download size={15} /> {t('analytics.export_report', 'Export Report')}
          </button>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex gap-1 bg-dark-surface rounded-xl p-1 border border-dark-border overflow-x-auto">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all flex-1 justify-center whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-primary-600 text-on-primary shadow-lg shadow-primary-600/20'
                : 'text-t-secondary hover:text-white hover:bg-dark-surface2'
            }`}
          >
            {tab.icon}
            <span className="hidden md:inline">{tab.label}</span>
          </button>
        ))}
      </div>

      {/* ════════════════ OVERVIEW TAB ════════════════ */}
      {activeTab === 'planner' && canPlanner && (
        <Suspense fallback={<div className="text-center text-t-muted py-12">{t('analytics.loading', 'Loading…')}</div>}>
          <PlannerStatsPanel enabled={canPlanner} />
        </Suspense>
      )}

      {activeTab === 'overview' && (
        <>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            {[
              { key: 'total_members', label: t('analytics.kpis.total_members', 'Total Members'),       value: kpis?.total_members?.toLocaleString() ?? '—',                                       icon: <Users size={18} />,       color: 'text-blue-400',   bg: 'bg-blue-500/15',     sparkColor: '#3b82f6', trend: overviewTrends?.members,  isMoney: false },
              { key: 'avg_points',    label: t('analytics.kpis.avg_points_per_member', 'Avg Points / Member'), value: kpis?.avg_points_per_member?.toLocaleString() ?? '—',                          icon: <Award size={18} />,       color: 'text-amber-400',  bg: 'bg-amber-500/15',    sparkColor: '#f59e0b', trend: overviewTrends?.points,   isMoney: false },
              { key: 'active_stays',  label: t('analytics.kpis.active_stays', 'Active Stays'),         value: kpis?.active_stays ?? '—',                                                         icon: <TrendingUp size={18} />,  color: 'text-success',  bg: 'bg-success/15',    sparkColor: '#22c55e', trend: overviewTrends?.stays,    isMoney: false },
              { key: 'revenue_month', label: t('analytics.kpis.revenue_month', 'Revenue (Month)'),     value: kpis ? `$${Number(kpis.revenue_this_month).toLocaleString()}` : '—',               icon: <DollarSign size={18} />,  color: 'text-purple-400', bg: 'bg-purple-500/15',   sparkColor: '#a855f7', trend: overviewTrends?.revenue,  isMoney: true  },
            ].map(m => {
              const delta = m.trend?.delta_pct
              return (
                <div key={m.key} className="bg-dark-surface rounded-xl border border-dark-border p-5">
                  <div className="flex items-start justify-between mb-3">
                    <div className={`inline-flex p-2 rounded-lg ${m.bg} ${m.color}`}>{m.icon}</div>
                    {delta != null && (
                      <span className={`inline-flex items-center gap-0.5 text-[11px] font-bold tabular-nums ${
                        delta >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}>
                        {delta >= 0 ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                        {Math.abs(delta)}%
                      </span>
                    )}
                  </div>
                  <p className="text-2xl font-bold text-white">{m.value}</p>
                  <p className="text-xs text-t-secondary mt-0.5">{m.label}</p>
                  {/* Inline 30-day sparkline. Hidden until trend lands so
                      we don't flash an empty box. */}
                  {m.trend?.trend && m.trend.trend.length > 0 && (
                    <div className="mt-2 -mx-1 -mb-1">
                      <ResponsiveContainer width="100%" height={36}>
                        <AreaChart data={m.trend.trend} margin={{ top: 2, right: 2, left: 2, bottom: 0 }}>
                          <defs>
                            <linearGradient id={`spark-${m.key}`} x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%"  stopColor={m.sparkColor} stopOpacity={0.4} />
                              <stop offset="95%" stopColor={m.sparkColor} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <Area type="monotone" dataKey="value" stroke={m.sparkColor} fill={`url(#spark-${m.key})`} strokeWidth={1.5} dot={false} isAnimationActive={false} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* Team operations — planner health for the current month. Only
              rendered for Enterprise orgs (the fetch is entitlement-gated). */}
          {canPlanner && plannerOverview && (() => {
            const n = (v: any) => Number(v) || 0
            const byEmp = (plannerOverview.by_employee ?? []) as any[]
            const tot = byEmp.reduce((s, e) => s + n(e.total), 0)
            const dn = byEmp.reduce((s, e) => s + n(e.completed), 0)
            const rate = tot > 0 ? Math.round((dn / tot) * 100) : 0
            const workedH = byEmp.reduce((s, e) => s + n(e.worked_minutes), 0) / 60
            const c = plannerOverview.completion || {}
            const onTime = n(c.on_time), late = n(c.late)
            const otPct = (onTime + late) > 0 ? Math.round((onTime / (onTime + late)) * 100) : null
            const ops = [
              { key: 'tasks',  label: t('analytics.ops.tasks', 'Tasks this month'), value: tot.toLocaleString(), icon: <ClipboardList size={18} />, color: 'text-blue-400',   bg: 'bg-blue-500/15',   sub: '' },
              { key: 'rate',   label: t('analytics.ops.completion', 'Completion rate'), value: `${rate}%`, icon: <CheckCircle2 size={18} />, color: 'text-success', bg: 'bg-success/15', sub: `${dn} of ${tot} done` },
              { key: 'hours',  label: t('analytics.ops.hours', 'Hours worked'), value: `${workedH.toFixed(1)}h`, icon: <Clock size={18} />, color: 'text-amber-400', bg: 'bg-amber-500/15', sub: 'done tasks' },
              { key: 'ontime', label: t('analytics.ops.on_time', 'On-time'), value: otPct == null ? '—' : `${otPct}%`, icon: <Timer size={18} />, color: 'text-purple-400', bg: 'bg-purple-500/15', sub: otPct == null ? 'no tracked completions' : `${onTime} on time · ${late} late` },
            ]
            return (
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <ClipboardList size={15} className="text-primary-400" />
                  <h3 className="text-sm font-semibold text-white">{t('analytics.ops.title', 'Team operations')}</h3>
                  <span className="text-[11px] text-t-secondary">{t('analytics.ops.this_month', 'this month')} ·{' '}
                    <button onClick={() => setActiveTab('planner')} className="text-primary-400 hover:underline">{t('analytics.ops.full', 'full planner analytics →')}</button>
                  </span>
                </div>
                <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                  {ops.map(m => (
                    <div key={m.key} className="bg-dark-surface rounded-xl border border-dark-border p-5">
                      <div className={`inline-flex p-2 rounded-lg ${m.bg} ${m.color} mb-3`}>{m.icon}</div>
                      <p className="text-2xl font-bold text-white">{m.value}</p>
                      <p className="text-xs text-t-secondary mt-0.5">{m.label}</p>
                      {m.sub && <p className="text-[11px] text-t-muted mt-0.5">{m.sub}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}

          {/* Points Activity */}
          <Card>
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-base font-semibold text-white">{t('analytics.cards.points_activity', 'Points Activity')}</h3>
                <p className="text-xs text-t-muted mt-0.5">{t('analytics.cards.points_activity_sub', 'Points earned vs redeemed over time')}</p>
              </div>
              <div className="flex gap-1 bg-dark-surface2 rounded-lg p-1">
                {POINTS_RANGES.map(r => (
                  <button key={r.days} onClick={() => setPointsDays(r.days)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${pointsDays === r.days ? 'bg-primary-600 text-on-primary shadow-xs' : 'text-t-secondary hover:text-white'}`}>
                    {t(`analytics.ranges.${r.labelKey}`)}
                  </button>
                ))}
              </div>
            </div>
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={pointsData ?? []}>
                <defs>
                  <linearGradient id="gEarned" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#c9a84c" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#c9a84c" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gRedeemed" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#32d74b" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#32d74b" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => v?.slice(5) ?? v} />
                <YAxis tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => v >= 1000 ? `${(v/1000).toFixed(0)}k` : v} />
                <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} formatter={(v: any) => Number(v).toLocaleString()} />
                <Legend formatter={CH.legendText} />
                <Area type="monotone" dataKey="earned" stroke="#c9a84c" strokeWidth={2} fill="url(#gEarned)" name={t('analytics.series.earned', 'Earned')} />
                <Area type="monotone" dataKey="redeemed" stroke="#32d74b" strokeWidth={2} fill="url(#gRedeemed)" name={t('analytics.series.redeemed', 'Redeemed')} />
              </AreaChart>
            </ResponsiveContainer>
          </Card>

          {/* Tier + Revenue by Room Type */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2">
                <PieIcon size={16} className="text-primary-400" /> {t('analytics.cards.tier_distribution', 'Tier Distribution')}
              </h3>
              <div className="flex gap-6 items-center">
                <ResponsiveContainer width="55%" height={220}>
                  <PieChart>
                    <Pie data={tierDist} dataKey="count" cx="50%" cy="50%" innerRadius={55} outerRadius={90}>
                      {tierDist.map((_: any, i: number) => <Cell key={i} fill={TIER_COLORS[i % TIER_COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex-1 space-y-2">
                  {tierDist.map((tier: any, i: number) => {
                    const total = tierDist.reduce((s: number, x: any) => s + x.count, 0)
                    const pct = total > 0 ? Math.round((tier.count / total) * 100) : 0
                    return (
                      <div key={i} className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: TIER_COLORS[i % TIER_COLORS.length] }} />
                        <div className="flex-1">
                          <div className="flex justify-between mb-0.5">
                            <span className="text-xs font-medium text-hx-e0e0e0">{tier.tier}</span>
                            <span className="text-xs text-t-secondary">{tier.count} ({pct}%)</span>
                          </div>
                          <div className="h-1.5 bg-dark-surface3 rounded-full">
                            <div className="h-1.5 rounded-full" style={{ width: `${pct}%`, backgroundColor: TIER_COLORS[i % TIER_COLORS.length] }} />
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </Card>

            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2">
                <Hotel size={16} className="text-purple-400" /> {t('analytics.cards.revenue_by_room_type', 'Revenue by Room Type')}
              </h3>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={revenue ?? []} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => `$${(v/1000).toFixed(0)}k`} />
                  <YAxis dataKey="room_type" type="category" tick={{ fontSize: 11, fill: CH.tick }} width={85} />
                  <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} formatter={(v: any) => `$${Number(v).toLocaleString()}`} />
                  <Bar dataKey="revenue" fill="#8b5cf6" radius={[0, 4, 4, 0]} name={t('analytics.series.revenue', 'Revenue')} />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          </div>

          {/* Member Growth */}
          <Card>
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <Activity size={16} className="text-amber-400" /> {t('analytics.cards.member_growth', 'Member Growth')}
              </h3>
              <div className="flex gap-1 bg-dark-surface2 rounded-lg p-1">
                {GROWTH_RANGES.map(r => (
                  <button key={r.months} onClick={() => setGrowthMonths(r.months)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${growthMonths === r.months ? 'bg-primary-600 text-on-primary shadow-xs' : 'text-t-secondary hover:text-white'}`}>
                    {t(`analytics.ranges.${r.labelKey}`)}
                  </button>
                ))}
              </div>
            </div>
            <ResponsiveContainer width="100%" height={240}>
              <ComposedChart data={memberGrowth ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: CH.tick }} />
                <YAxis tick={{ fontSize: 11, fill: CH.tick }} />
                <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} />
                <Legend formatter={CH.legendText} />
                <Bar dataKey="new_members" fill="#c9a84c" radius={[4, 4, 0, 0]} name={t('analytics.series.new_members', 'New Members')} opacity={0.8} />
                <Line type="monotone" dataKey="new_members" stroke="#9a7a30" strokeWidth={2} dot={false} name={t('analytics.series.trend', 'Trend')} />
              </ComposedChart>
            </ResponsiveContainer>
          </Card>

          {/* Top Members Table */}
          <Card>
            <h3 className="text-base font-semibold text-white mb-4">{t('analytics.cards.top_members', 'Top Members by Lifetime Points')}</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-t-secondary text-xs uppercase tracking-wide border-b border-dark-border">
                    <th className="pb-3 font-semibold">{t('analytics.table.rank', '#')}</th>
                    <th className="pb-3 font-semibold">{t('analytics.table.member', 'Member')}</th>
                    <th className="pb-3 font-semibold">{t('analytics.table.tier', 'Tier')}</th>
                    <th className="pb-3 font-semibold text-right">{t('analytics.table.lifetime_points', 'Lifetime Points')}</th>
                    <th className="pb-3 font-semibold text-right">{t('analytics.table.current_balance', 'Current Balance')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dark-border">
                  {(overview?.top_members ?? []).map((m: any, i: number) => (
                    <tr key={i} className="hover:bg-dark-surface2 transition-colors">
                      <td className="py-3 text-t-muted font-bold">{i + 1}</td>
                      <td className="py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-7 h-7 rounded-full bg-primary-500/20 flex items-center justify-center shrink-0">
                            <span className="text-xs font-bold text-primary-400">{m.name?.charAt(0)}</span>
                          </div>
                          <div>
                            <p className="font-semibold text-white">{m.name}</p>
                            <p className="text-xs text-t-muted">{m.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3">
                        <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-semibold bg-dark-surface3 text-t-soft">{m.tier}</span>
                      </td>
                      <td className="py-3 font-bold text-white text-right">{m.lifetime_points?.toLocaleString()}</td>
                      <td className="py-3 text-t-soft text-right">{m.current_points?.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* ════════════════ MARKETING TAB ════════════════
          Channel attribution view (2026-06-12). Surfaces:
          1. KPI row — total visitors / leads / conversion rate / top channel
          2. Per-channel visitors + leads + conversion bar chart
          3. Lead-channel pie + explicit `inquiries.source` rollup table
          4. Top 10 landing pages with visit/lead counts
          All driven by the shared `channelDays` range chip below. */}
      {activeTab === 'marketing' && (
        <>
          {/* Date range chips — single source of truth across the 3 new
              channel-attribution tabs (Marketing here + Chat sub-panel +
              Bookings sub-panel). State + onChange shared so switching
              ranges refetches every related panel at once. */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-t-secondary uppercase tracking-wider">
              {t('analytics.range', 'Range')}
            </span>
            {CHANNEL_RANGES.map(r => (
              <button
                key={r.days}
                onClick={() => setChannelDays(r.days)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  channelDays === r.days
                    ? 'bg-primary-600 text-on-primary'
                    : 'bg-dark-surface border border-dark-border text-t-secondary hover:text-white hover:bg-dark-surface2'
                }`}
              >
                {r.label}
              </button>
            ))}
            <div className="ml-auto">
              <button
                onClick={() => {
                  const rows = marketingData?.channels ?? []
                  const csv = ['channel,visitors,leads,conversion_rate', ...rows.map((r: any) => `${channelLabel(r.channel)},${r.visitors},${r.leads},${r.conversion_rate}`)].join('\n')
                  const blob = new Blob([csv], { type: 'text/csv' })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  a.href = url; a.download = `marketing-channels-${channelDays}d.csv`; a.click()
                  URL.revokeObjectURL(url)
                }}
                className="flex items-center gap-1.5 bg-dark-surface border border-dark-border text-t-secondary px-3 py-1.5 rounded-lg text-xs font-semibold hover:text-white hover:bg-dark-surface2 transition-colors"
              >
                <Download size={13} /> {t('analytics.export_csv', 'Export CSV')}
              </button>
            </div>
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            {(() => {
              const channels = marketingData?.channels ?? []
              const totalVisitors = channels.reduce((sum: number, c: any) => sum + (c.visitors || 0), 0)
              const totalLeads = channels.reduce((sum: number, c: any) => sum + (c.leads || 0), 0)
              const overallRate = totalVisitors > 0 ? ((totalLeads * 100) / totalVisitors).toFixed(2) : '0.00'
              const topChannel = channels[0]?.channel
              return [
                { label: t('analytics.marketing.kpi_visitors', 'Total Visitors'), value: totalVisitors.toLocaleString(), icon: <Eye size={18} />, color: 'text-blue-400', bg: 'bg-blue-500/15' },
                { label: t('analytics.marketing.kpi_leads', 'Total Leads'), value: totalLeads.toLocaleString(), icon: <UserCheck size={18} />, color: 'text-emerald-400', bg: 'bg-emerald-500/15' },
                { label: t('analytics.marketing.kpi_conv', 'Overall Conv. Rate'), value: `${overallRate}%`, icon: <Target size={18} />, color: 'text-purple-400', bg: 'bg-purple-500/15' },
                { label: t('analytics.marketing.kpi_top', 'Top Channel'), value: topChannel ? channelLabel(topChannel) : '—', icon: <TrendingUp size={18} />, color: 'text-amber-400', bg: 'bg-amber-500/15' },
              ].map((k, i) => (
                <div key={i} className="bg-dark-surface rounded-xl border border-dark-border p-5">
                  <div className={`inline-flex p-2 rounded-lg ${k.bg} ${k.color} mb-3`}>{k.icon}</div>
                  <div className="text-2xl font-bold tracking-tight text-white">{k.value}</div>
                  <div className="text-[11px] text-t-secondary uppercase tracking-wider mt-1">{k.label}</div>
                </div>
              ))
            })()}
          </div>

          {/* Honest-attribution explainer — surfaces only when a meaningful
              share of traffic is in the Unknown bucket, so customers know
              the bucket exists + how to reduce it (Google auto-tagging). */}
          {(() => {
            const unknown = (marketingData?.channels ?? []).find((c: any) => c.channel === 'unknown')
            const total = (marketingData?.channels ?? []).reduce((s: number, c: any) => s + (c.visitors || 0), 0)
            const pct = total > 0 && unknown ? Math.round((unknown.visitors / total) * 100) : 0
            if (pct < 20) return null
            return (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex items-start gap-3">
                <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-200/90 leading-relaxed">
                  <div className="font-semibold text-amber-100 mb-1">{pct}% of your visitors land with no Referer header — bucketed as Unknown.</div>
                  This usually means paid traffic where the ad platform strips the referer (most common: Google Ads without auto-tagging enabled). To attribute these correctly, enable <span className="text-amber-100 font-semibold">Auto-tagging in Google Ads</span> (Settings → Account settings) so every click adds <code className="font-mono bg-amber-500/20 px-1 rounded-sm">?gclid=...</code>. After that, those visitors will land in the Google Ads bucket within minutes.
                </div>
              </div>
            )
          })()}

          {/* Per-channel bar chart — visitors + leads side by side.
              Filter out empty channels so the chart doesn't waste horizontal
              space on zero-bars. Pre-sorted by visitors desc server-side. */}
          <SectionCard title={t('analytics.marketing.by_channel', 'Visitors and leads by channel')} icon={<BarChart3 size={16} />}>
            {(() => {
              const data = (marketingData?.channels ?? [])
                .filter((c: any) => (c.visitors || 0) > 0 || (c.leads || 0) > 0)
                .map((c: any) => ({ ...c, label: channelLabel(c.channel) }))
              if (data.length === 0) {
                return <div className="text-center text-t-secondary py-12 text-sm">{t('analytics.marketing.no_channels', 'No visitor/lead data in this range yet.')}</div>
              }
              return (
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={data} barCategoryGap="20%" margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                    <XAxis dataKey="label" stroke={CH.tick} tick={CH.label} interval={0} />
                    <YAxis stroke={CH.tick} tick={CH.label} />
                    <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} cursor={{ fill: CH.cursor }} />
                    <Legend wrapperStyle={CH.legend} formatter={CH.legendText} />
                    <Bar dataKey="visitors" fill="#3b82f6" name="Visitors" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="leads"    fill="#32d74b" name="Leads"    radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )
            })()}
          </SectionCard>

          {/* Two-column row: lead-share pie + explicit source rollup */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SectionCard title={t('analytics.marketing.leads_share', 'Lead share by channel')} icon={<PieIcon size={16} />}>
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie
                    data={(marketingData?.channels ?? []).filter((c: any) => c.leads > 0).map((c: any) => ({ name: channelLabel(c.channel), value: c.leads, color: channelColor(c.channel) }))}
                    dataKey="value"
                    nameKey="name"
                    cx="50%" cy="50%"
                    outerRadius={90}
                    label={CH.pieLabel((d: any) => d.value > 0 ? d.name : '')}
                  >
                    {(marketingData?.channels ?? []).filter((c: any) => c.leads > 0).map((c: any, i: number) => (
                      <Cell key={i} fill={channelColor(c.channel)} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} />
                </PieChart>
              </ResponsiveContainer>
            </SectionCard>

            <SectionCard title={t('analytics.marketing.explicit', 'Explicit lead sources')} icon={<Briefcase size={16} />}>
              <div className="overflow-x-auto -mx-2">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-t-secondary text-[11px] uppercase tracking-wider">
                      <th className="text-left py-2 px-2">{t('analytics.marketing.source', 'Source')}</th>
                      <th className="text-right py-2 px-2">{t('analytics.marketing.leads_count', 'Leads')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-dark-border/40">
                    {(marketingData?.explicit_sources ?? []).length === 0 && (
                      <tr><td colSpan={2} className="py-6 text-center text-t-secondary text-xs">{t('analytics.marketing.no_explicit', 'No leads have an explicit `source` tag. Capture it on inquiry creation for richer reports.')}</td></tr>
                    )}
                    {(marketingData?.explicit_sources ?? []).map((row: any, i: number) => (
                      <tr key={i} className="hover:bg-dark-surface2/40">
                        <td className="py-2 px-2 text-white">{row.source}</td>
                        <td className="py-2 px-2 text-right text-emerald-400 font-bold tabular-nums">{row.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          </div>

          {/* Top landing pages — where chat-widget visitors first arrive. */}
          <SectionCard title={t('analytics.marketing.top_landing', 'Top landing pages')} icon={<Globe size={16} />}>
            <div className="overflow-x-auto -mx-2">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-t-secondary text-[11px] uppercase tracking-wider">
                    <th className="text-left py-2 px-2">{t('analytics.marketing.page', 'Landing page')}</th>
                    <th className="text-right py-2 px-2">{t('analytics.marketing.visits', 'Visits')}</th>
                    <th className="text-right py-2 px-2">{t('analytics.marketing.leads_count', 'Leads')}</th>
                    <th className="text-right py-2 px-2">{t('analytics.marketing.conv', 'Conv.')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dark-border/40">
                  {(marketingData?.top_landing ?? []).length === 0 && (
                    <tr><td colSpan={4} className="py-6 text-center text-t-secondary text-xs">{t('analytics.marketing.no_pages', 'No landing-page data in this range.')}</td></tr>
                  )}
                  {(marketingData?.top_landing ?? []).map((row: any, i: number) => {
                    const rate = row.visits > 0 ? ((row.leads * 100) / row.visits).toFixed(1) : '0.0'
                    return (
                      <tr key={i} className="hover:bg-dark-surface2/40">
                        <td className="py-2 px-2 text-white truncate max-w-xs" title={row.current_page}>{row.current_page}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{row.visits}</td>
                        <td className="py-2 px-2 text-right text-emerald-400 font-bold tabular-nums">{row.leads}</td>
                        <td className="py-2 px-2 text-right text-purple-400 tabular-nums">{rate}%</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}

      {/* ════════════════ POINTS TAB ════════════════ */}
      {/* Points & Rewards content is now rendered inside the unified
          Loyalty tab (id 'members'). The standalone 'points' tab was
          dropped per user direction. */}
      {activeTab === 'members' && (
        <>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            {[
              { key: 'issued', label: t('analytics.kpis.issued_this_month', 'Issued This Month'), value: kpis?.points_issued_this_month?.toLocaleString() ?? '—', icon: <ArrowUpRight size={18} />, color: 'text-success', bg: 'bg-success/15' },
              { key: 'redeemed', label: t('analytics.kpis.redeemed_this_month', 'Redeemed This Month'), value: kpis?.points_redeemed_this_month?.toLocaleString() ?? '—', icon: <ArrowDownRight size={18} />, color: 'text-danger', bg: 'bg-danger/15' },
              { key: 'outstanding', label: t('analytics.kpis.outstanding_points', 'Outstanding Points'), value: kpis?.total_outstanding_points?.toLocaleString() ?? '—', icon: <Target size={18} />, color: 'text-amber-400', bg: 'bg-amber-500/15' },
              { key: 'rate', label: t('analytics.kpis.redemption_rate', 'Redemption Rate'), value: `${kpis?.redemption_rate ?? 0}%`, icon: <Zap size={18} />, color: 'text-purple-400', bg: 'bg-purple-500/15' },
            ].map(m => (
              <div key={m.key} className="bg-dark-surface rounded-xl border border-dark-border p-5">
                <div className={`inline-flex p-2 rounded-lg ${m.bg} ${m.color} mb-3`}>{m.icon}</div>
                <p className="text-2xl font-bold text-white">{m.value}</p>
                <p className="text-xs text-t-secondary mt-0.5">{m.label}</p>
              </div>
            ))}
          </div>

          <Card>
            <div className="flex items-center justify-between mb-5">
              <div><h3 className="text-base font-semibold text-white">{t('analytics.cards.points_flow', 'Points Flow')}</h3><p className="text-xs text-t-muted mt-0.5">{t('analytics.cards.points_flow_sub', 'Earned vs redeemed over time')}</p></div>
              <div className="flex gap-1 bg-dark-surface2 rounded-lg p-1">
                {POINTS_RANGES.map(r => (
                  <button key={r.days} onClick={() => setPointsDays(r.days)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${pointsDays === r.days ? 'bg-primary-600 text-on-primary shadow-xs' : 'text-t-secondary hover:text-white'}`}>
                    {t(`analytics.ranges.${r.labelKey}`)}
                  </button>
                ))}
              </div>
            </div>
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={pointsData ?? []}>
                <defs>
                  <linearGradient id="gEarned2" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#c9a84c" stopOpacity={0.25} /><stop offset="95%" stopColor="#c9a84c" stopOpacity={0} /></linearGradient>
                  <linearGradient id="gRedeemed2" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#32d74b" stopOpacity={0.25} /><stop offset="95%" stopColor="#32d74b" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => v?.slice(5) ?? v} />
                <YAxis tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => v >= 1000 ? `${(v/1000).toFixed(0)}k` : v} />
                <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} formatter={(v: any) => Number(v).toLocaleString()} />
                <Legend formatter={CH.legendText} />
                <Area type="monotone" dataKey="earned" stroke="#c9a84c" strokeWidth={2} fill="url(#gEarned2)" name={t('analytics.series.earned', 'Earned')} />
                <Area type="monotone" dataKey="redeemed" stroke="#32d74b" strokeWidth={2} fill="url(#gRedeemed2)" name={t('analytics.series.redeemed', 'Redeemed')} />
              </AreaChart>
            </ResponsiveContainer>
          </Card>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><Zap size={16} className="text-purple-400" /> {t('analytics.cards.redemption_trend', 'Redemption Rate Trend')}</h3>
              <ResponsiveContainer width="100%" height={250}>
                <ComposedChart data={redemptionTrend ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: CH.tick }} />
                  <YAxis yAxisId="left" tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => v >= 1000 ? `${(v/1000).toFixed(0)}k` : v} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => `${v}%`} />
                  <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} />
                  <Legend formatter={CH.legendText} />
                  <Bar yAxisId="left" dataKey="earned" fill="#c9a84c" opacity={0.6} radius={[3, 3, 0, 0]} name={t('analytics.series.earned', 'Earned')} />
                  <Bar yAxisId="left" dataKey="redeemed" fill="#32d74b" opacity={0.6} radius={[3, 3, 0, 0]} name={t('analytics.series.redeemed', 'Redeemed')} />
                  <Line yAxisId="right" type="monotone" dataKey="rate" stroke="#8b5cf6" strokeWidth={2.5} dot={{ r: 3, fill: '#8b5cf6' }} name={t('analytics.series.rate_pct', 'Rate %')} />
                </ComposedChart>
              </ResponsiveContainer>
            </Card>

            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><Target size={16} className="text-amber-400" /> {t('analytics.cards.points_balance_distribution', 'Points Balance Distribution')}</h3>
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={pointsDist ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                  <XAxis dataKey="range" tick={{ fontSize: 11, fill: CH.tick }} />
                  <YAxis tick={{ fontSize: 11, fill: CH.tick }} />
                  <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} />
                  <Bar dataKey="members" fill="#6366f1" radius={[4, 4, 0, 0]} name={t('analytics.series.members', 'Members')} />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          </div>

          <Card>
            <h3 className="text-base font-semibold text-white mb-2 flex items-center gap-2"><AlertTriangle size={16} className="text-amber-400" /> {t('analytics.cards.points_expiry_forecast', 'Points Expiry Forecast')}</h3>
            <p className="text-xs text-t-muted mb-5">{t('analytics.cards.points_expiry_sub', 'Points scheduled to expire in upcoming months')}</p>
            {(expiryForecast ?? []).length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={expiryForecast ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: CH.tick }} />
                  <YAxis tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => v >= 1000 ? `${(v/1000).toFixed(0)}k` : v} />
                  <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} formatter={(v: any, name: any) => [Number(v).toLocaleString(), name === 'points' ? t('analytics.series.points', 'Points') : name]} />
                  <Bar dataKey="points" fill="#f59e0b" radius={[4, 4, 0, 0]} name={t('analytics.series.expiring_points', 'Expiring Points')} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-t-muted text-sm py-8 text-center">{t('analytics.cards.no_expiry_data', 'No points expiry data available')}</p>
            )}
          </Card>

          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-dark-surface rounded-xl border border-dark-border p-5">
              <p className="text-xs text-t-secondary mb-1">{t('analytics.kpis.outstanding_points', 'Outstanding Points')}</p>
              <p className="text-2xl font-bold text-amber-400">{(kpis?.total_outstanding_points ?? 0).toLocaleString()}</p>
            </div>
            <div className="bg-dark-surface rounded-xl border border-dark-border p-5">
              <p className="text-xs text-t-secondary mb-1">{t('analytics.kpis.estimated_liability', 'Estimated Liability')}</p>
              <p className="text-2xl font-bold text-purple-400">${(kpis?.point_liability_currency ?? 0).toLocaleString()}</p>
            </div>
            <div className="bg-dark-surface rounded-xl border border-dark-border p-5">
              <p className="text-xs text-t-secondary mb-1">{t('analytics.kpis.avg_points_per_member', 'Avg Points / Member')}</p>
              <p className="text-2xl font-bold text-blue-400">{(kpis?.avg_points_per_member ?? 0).toLocaleString()}</p>
            </div>
            <div className="bg-dark-surface rounded-xl border border-dark-border p-5">
              <p className="text-xs text-t-secondary mb-1">{t('analytics.kpis.engaged_members_30d', 'Engaged Members (30d)')}</p>
              <p className="text-2xl font-bold text-success">{(kpis?.engaged_members_30d ?? 0).toLocaleString()}</p>
            </div>
          </div>
        </>
      )}

      {/* ════════════════ MEMBERS TAB ════════════════ */}
      {activeTab === 'members' && (
        <>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            {[
              { key: 'total', label: t('analytics.kpis.total_members', 'Total Members'), value: kpis?.total_members?.toLocaleString() ?? '—', color: 'text-blue-400', bg: 'bg-blue-500/15', icon: <Users size={18} /> },
              { key: 'active', label: t('analytics.kpis.active_members', 'Active Members'), value: kpis?.active_members?.toLocaleString() ?? '—', color: 'text-success', bg: 'bg-success/15', icon: <Activity size={18} /> },
              { key: 'new', label: t('analytics.kpis.new_this_month', 'New This Month'), value: kpis?.new_members_this_month?.toLocaleString() ?? '—', color: 'text-primary-400', bg: 'bg-primary-500/15', icon: <ArrowUpRight size={18} /> },
              { key: 'engaged', label: t('analytics.kpis.engaged_30d', 'Engaged (30d)'), value: kpis?.engaged_members_30d?.toLocaleString() ?? '—', color: 'text-amber-400', bg: 'bg-amber-500/15', icon: <Zap size={18} /> },
            ].map(m => (
              <div key={m.key} className="bg-dark-surface rounded-xl border border-dark-border p-5">
                <div className={`inline-flex p-2 rounded-lg ${m.bg} ${m.color} mb-3`}>{m.icon}</div>
                <p className="text-2xl font-bold text-white">{m.value}</p>
                <p className="text-xs text-t-secondary mt-0.5">{m.label}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><Activity size={16} className="text-success" /> {t('analytics.cards.member_engagement', 'Member Engagement')}</h3>
              <div className="flex gap-6 items-center">
                <ResponsiveContainer width="45%" height={220}>
                  <PieChart>
                    <Pie data={engagement ?? []} dataKey="count" nameKey="segment" cx="50%" cy="50%" innerRadius={50} outerRadius={85}>
                      {(engagement ?? []).map((e: any, i: number) => <Cell key={i} fill={e.color} />)}
                    </Pie>
                    <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex-1 space-y-3">
                  {(engagement ?? []).map((e: any, i: number) => {
                    const total = (engagement ?? []).reduce((s: number, x: any) => s + x.count, 0)
                    const pct = total > 0 ? Math.round((e.count / total) * 100) : 0
                    return (
                      <div key={i} className="flex items-center gap-3">
                        <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: e.color }} />
                        <div className="flex-1">
                          <div className="flex justify-between mb-0.5">
                            <span className="text-xs font-medium text-hx-e0e0e0">{e.segment}</span>
                            <span className="text-xs text-t-secondary">{e.count} ({pct}%)</span>
                          </div>
                          <div className="h-1.5 bg-dark-surface3 rounded-full">
                            <div className="h-1.5 rounded-full" style={{ width: `${pct}%`, backgroundColor: e.color }} />
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </Card>

            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><PieIcon size={16} className="text-primary-400" /> {t('analytics.cards.tier_distribution', 'Tier Distribution')}</h3>
              <div className="flex gap-6 items-center">
                <ResponsiveContainer width="55%" height={220}>
                  <PieChart>
                    <Pie data={tierDist} dataKey="count" cx="50%" cy="50%" innerRadius={55} outerRadius={90}>
                      {tierDist.map((_: any, i: number) => <Cell key={i} fill={TIER_COLORS[i % TIER_COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex-1 space-y-2">
                  {tierDist.map((tier: any, i: number) => {
                    const total = tierDist.reduce((s: number, x: any) => s + x.count, 0)
                    const pct = total > 0 ? Math.round((tier.count / total) * 100) : 0
                    return (
                      <div key={i} className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: TIER_COLORS[i % TIER_COLORS.length] }} />
                        <div className="flex-1">
                          <div className="flex justify-between mb-0.5">
                            <span className="text-xs font-medium text-hx-e0e0e0">{tier.tier}</span>
                            <span className="text-xs text-t-secondary">{tier.count} ({pct}%)</span>
                          </div>
                          <div className="h-1.5 bg-dark-surface3 rounded-full">
                            <div className="h-1.5 rounded-full" style={{ width: `${pct}%`, backgroundColor: TIER_COLORS[i % TIER_COLORS.length] }} />
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </Card>
          </div>

          <Card>
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-base font-semibold text-white flex items-center gap-2"><TrendingUp size={16} className="text-amber-400" /> {t('analytics.cards.member_growth', 'Member Growth')}</h3>
              <div className="flex gap-1 bg-dark-surface2 rounded-lg p-1">
                {GROWTH_RANGES.map(r => (
                  <button key={r.months} onClick={() => setGrowthMonths(r.months)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${growthMonths === r.months ? 'bg-primary-600 text-on-primary shadow-xs' : 'text-t-secondary hover:text-white'}`}>
                    {t(`analytics.ranges.${r.labelKey}`)}
                  </button>
                ))}
              </div>
            </div>
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={memberGrowth ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: CH.tick }} />
                <YAxis tick={{ fontSize: 11, fill: CH.tick }} />
                <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} />
                <Legend formatter={CH.legendText} />
                <Bar dataKey="new_members" fill="#c9a84c" radius={[4, 4, 0, 0]} name={t('analytics.series.new_members', 'New Members')} opacity={0.8} />
                <Line type="monotone" dataKey="new_members" stroke="#9a7a30" strokeWidth={2} dot={false} name={t('analytics.series.trend', 'Trend')} />
              </ComposedChart>
            </ResponsiveContainer>
          </Card>

          <Card>
            <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><Target size={16} className="text-blue-400" /> {t('analytics.cards.member_points_distribution', 'Member Points Balance Distribution')}</h3>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={pointsDist ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                <XAxis dataKey="range" tick={{ fontSize: 11, fill: CH.tick }} />
                <YAxis tick={{ fontSize: 11, fill: CH.tick }} />
                <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} />
                <Bar dataKey="members" fill="#6366f1" radius={[4, 4, 0, 0]} name={t('analytics.series.members', 'Members')} />
              </BarChart>
            </ResponsiveContainer>
          </Card>

          {/* ─── Tier movement ─── */}
          <Card>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <MoveRight size={16} className="text-amber-400" /> {t('analytics.cards.tier_movement', 'Tier movement')}
              </h3>
              <select value={tierMoveDays} onChange={e => setTierMoveDays(Number(e.target.value))}
                className="bg-dark-bg border border-dark-border rounded-lg px-2 py-1 text-xs text-white">
                <option value={30}>{t('analytics.tier_windows.30', 'Last 30 days')}</option>
                <option value={90}>{t('analytics.tier_windows.90', 'Last 90 days')}</option>
                <option value={180}>{t('analytics.tier_windows.180', 'Last 6 months')}</option>
                <option value={365}>{t('analytics.tier_windows.365', 'Last year')}</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-3 mb-4">
              <div className="bg-panel-dim border border-emerald-500/20 rounded-lg p-3 text-center">
                <TrendingUp size={16} className="text-emerald-400 mx-auto mb-1" />
                <div className="text-xl font-bold text-white">{(tierMovement?.upgrades ?? 0).toLocaleString()}</div>
                <div className="text-[11px] text-t-muted">{t('analytics.cards.tier_upgrades', 'Upgrades')}</div>
              </div>
              <div className="bg-panel-dim border border-red-500/20 rounded-lg p-3 text-center">
                <TrendingDown size={16} className="text-red-400 mx-auto mb-1" />
                <div className="text-xl font-bold text-white">{(tierMovement?.downgrades ?? 0).toLocaleString()}</div>
                <div className="text-[11px] text-t-muted">{t('analytics.cards.tier_downgrades', 'Downgrades')}</div>
              </div>
              <div className="bg-panel-dim border border-dark-border rounded-lg p-3 text-center">
                <MoveRight size={16} className="text-t-soft mx-auto mb-1" />
                <div className="text-xl font-bold text-white">{(tierMovement?.lateral ?? 0).toLocaleString()}</div>
                <div className="text-[11px] text-t-muted">{t('analytics.cards.tier_lateral', 'No change')}</div>
              </div>
            </div>
            {(tierMovement?.flows ?? []).length > 0 ? (
              <div className="space-y-1">
                {(tierMovement?.flows ?? []).slice(0, 8).map((f: any, i: number) => (
                  <div key={i} className="flex items-center gap-3 py-1.5 px-2 rounded-lg hover:bg-dark-surface2">
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold"
                      style={{ backgroundColor: (f.from_color || '#666') + '22', color: ink(f.from_color || '#a0a0a0') }}>{f.from}</span>
                    <ChevronRight size={14} className={f.direction === 'up' ? 'text-emerald-400' : f.direction === 'down' ? 'text-red-400' : 'text-t-muted'} />
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold"
                      style={{ backgroundColor: (f.to_color || '#666') + '22', color: ink(f.to_color || '#a0a0a0') }}>{f.to}</span>
                    <span className="ml-auto text-sm text-white font-semibold">{f.count.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-t-muted text-center py-6">{t('analytics.cards.tier_no_movement', 'No tier movement in this window.')}</p>
            )}
          </Card>

          {/* ─── Cohort retention ─── */}
          <Card>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <Activity size={16} className="text-blue-400" /> {t('analytics.cards.cohort_retention', 'Cohort retention')}
                <span className="text-[11px] text-t-muted font-normal">{t('analytics.cards.cohort_retention_sub', 'members with a transaction in the month, as % of cohort size')}</span>
              </h3>
              <select value={cohortMonths} onChange={e => setCohortMonths(Number(e.target.value))}
                className="bg-dark-bg border border-dark-border rounded-lg px-2 py-1 text-xs text-white">
                <option value={3}>{t('analytics.cohort_options.3', 'Last 3 cohorts')}</option>
                <option value={6}>{t('analytics.cohort_options.6', 'Last 6 cohorts')}</option>
                <option value={12}>{t('analytics.cohort_options.12', 'Last 12 cohorts')}</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-t-secondary border-b border-dark-border">
                    <th className="pb-2 font-medium">{t('analytics.cards.cohort_col_cohort', 'Cohort')}</th>
                    <th className="pb-2 font-medium text-center">{t('analytics.cards.cohort_col_size', 'Size')}</th>
                    {Array.from({ length: 6 }).map((_, i) => (
                      <th key={i} className="pb-2 font-medium text-center text-[11px]">M{i}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(cohortRetention ?? []).length === 0 ? (
                    <tr><td colSpan={8} className="py-8 text-center text-t-muted">{t('analytics.cards.cohort_empty', 'No cohort data yet — members need at least one join-month + one transaction.')}</td></tr>
                  ) : (cohortRetention as any[]).map((c) => (
                    <tr key={c.cohort} className="border-b border-dark-border last:border-b-0">
                      <td className="py-2 text-white font-mono text-xs">{c.cohort}</td>
                      <td className="py-2 text-center text-t-soft">{c.size}</td>
                      {Array.from({ length: 6 }).map((_, i) => {
                        const cell = c.retention?.[i]
                        if (!cell) return <td key={i} className="py-2 text-center text-hx-3a3a3a">—</td>
                        const bg = cell.pct >= 70 ? 'rgba(50,215,75,0.25)' : cell.pct >= 40 ? 'rgba(255,159,10,0.25)' : 'rgba(239,68,68,0.18)'
                        return (
                          <td key={i} className="py-1 text-center">
                            <div className="inline-block min-w-[44px] px-2 py-1 rounded-sm text-xs font-semibold text-white"
                              style={{ backgroundColor: bg }}>{cell.pct}%</div>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* ─── At-risk members ─── */}
          <Card>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <AlertTriangle size={16} className="text-amber-400" /> {t('analytics.cards.at_risk', 'At-risk members')}
                <span className="text-[11px] text-t-muted font-normal">{t('analytics.cards.at_risk_sub', 'previously active, gone quiet')}</span>
              </h3>
              <select value={atRiskDays} onChange={e => setAtRiskDays(Number(e.target.value))}
                className="bg-dark-bg border border-dark-border rounded-lg px-2 py-1 text-xs text-white">
                <option value={30}>{t('analytics.at_risk_options.30', 'No activity 30+ days')}</option>
                <option value={60}>{t('analytics.at_risk_options.60', 'No activity 60+ days')}</option>
                <option value={90}>{t('analytics.at_risk_options.90', 'No activity 90+ days')}</option>
                <option value={180}>{t('analytics.at_risk_options.180', 'No activity 180+ days')}</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-t-secondary border-b border-dark-border">
                    <th className="pb-2 font-medium">{t('analytics.table.member', 'Member')}</th>
                    <th className="pb-2 font-medium">{t('analytics.table.tier', 'Tier')}</th>
                    <th className="pb-2 font-medium text-right">{t('analytics.table.lifetime_pts', 'Lifetime pts')}</th>
                    <th className="pb-2 font-medium text-right">{t('analytics.table.current_pts', 'Current pts')}</th>
                    <th className="pb-2 font-medium text-right">{t('analytics.table.days_quiet', 'Days quiet')}</th>
                    <th className="pb-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dark-border">
                  {(atRiskMembers ?? []).length === 0 ? (
                    <tr><td colSpan={6} className="py-8 text-center text-t-muted">{t('analytics.cards.at_risk_empty', 'Nobody at risk in this window — engagement looks healthy.')}</td></tr>
                  ) : (atRiskMembers as any[]).map((m) => (
                    <tr key={m.id} className="hover:bg-dark-surface2">
                      <td className="py-2">
                        <div className="text-white text-sm">{m.name}</div>
                        <div className="text-[11px] text-t-muted">{m.email}</div>
                      </td>
                      <td className="py-2">
                        {m.tier && (
                          <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold"
                            style={{ backgroundColor: (m.tier_color || '#666') + '22', color: ink(m.tier_color || '#a0a0a0') }}>
                            {m.tier}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right text-white font-semibold">{m.lifetime_points.toLocaleString()}</td>
                      <td className="py-2 text-right text-t-soft">{m.current_points.toLocaleString()}</td>
                      <td className="py-2 text-right">
                        <span className={`text-sm font-semibold ${m.days_since_activity >= 180 ? 'text-red-400' : m.days_since_activity >= 90 ? 'text-amber-400' : 'text-t-soft'}`}>
                          {m.days_since_activity}
                        </span>
                      </td>
                      <td className="py-2 text-right">
                        <Link to={`/members/${m.id}`} className="text-primary-400 hover:text-primary-300 text-xs font-semibold inline-flex items-center gap-1">
                          {t('analytics.table.open', 'Open')} <ChevronRight size={12} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* ════════════════ BOOKINGS TAB ════════════════ */}
      {activeTab === 'bookings' && (
        <>
          {/* Booking Source Performance (2026-06-12) — per-channel revenue,
              avg value, cancellation rate. Uses the shared channelDays range.
              Renders BEFORE the hotel ops triad so GMs see channel mix first. */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-t-secondary uppercase tracking-wider">{t('analytics.range', 'Range')}</span>
            {CHANNEL_RANGES.map(r => (
              <button
                key={r.days}
                onClick={() => setChannelDays(r.days)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  channelDays === r.days ? 'bg-primary-600 text-on-primary' : 'bg-dark-surface border border-dark-border text-t-secondary hover:text-white hover:bg-dark-surface2'
                }`}
              >
                {r.label}
              </button>
            ))}
            <div className="ml-auto">
              <button
                onClick={() => {
                  const rows = bookingSourceData?.by_channel ?? []
                  const csv = ['channel,bookings,revenue,avg_value,cancellations,cancellation_rate', ...rows.map((r: any) => `${r.channel},${r.bookings},${r.revenue},${r.avg_value},${r.cancellations},${r.cancellation_rate}`)].join('\n')
                  const blob = new Blob([csv], { type: 'text/csv' })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  a.href = url; a.download = `booking-sources-${channelDays}d.csv`; a.click()
                  URL.revokeObjectURL(url)
                }}
                className="flex items-center gap-1.5 bg-dark-surface border border-dark-border text-t-secondary px-3 py-1.5 rounded-lg text-xs font-semibold hover:text-white hover:bg-dark-surface2 transition-colors"
              >
                <Download size={13} /> {t('analytics.export_csv', 'Export CSV')}
              </button>
            </div>
          </div>

          <SectionCard title={t('analytics.bookings.source_perf', 'Revenue and bookings by PMS channel')} icon={<TrendingUp size={16} />}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-t-secondary text-[11px] uppercase tracking-wider">
                    <th className="text-left py-2 px-3">{t('analytics.bookings.channel', 'Channel')}</th>
                    <th className="text-right py-2 px-3">{t('analytics.bookings.count', 'Bookings')}</th>
                    <th className="text-right py-2 px-3">{t('analytics.bookings.revenue', 'Revenue')}</th>
                    <th className="text-right py-2 px-3">{t('analytics.bookings.avg', 'Avg Value')}</th>
                    <th className="text-right py-2 px-3">{t('analytics.bookings.cancel_rate', 'Cancel %')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dark-border/40">
                  {(bookingSourceData?.by_channel ?? []).length === 0 && (
                    <tr><td colSpan={5} className="py-6 text-center text-t-secondary text-xs">{t('analytics.bookings.no_source', 'No bookings in this range. The Smoobu PMS sync populates channel_name on every booking.')}</td></tr>
                  )}
                  {(bookingSourceData?.by_channel ?? []).map((row: any, i: number) => (
                    <tr key={i} className="hover:bg-dark-surface2/40">
                      <td className="py-2 px-3 text-white">
                        <span className="inline-block w-2 h-2 rounded-full mr-2" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                        {row.channel}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">{row.bookings}</td>
                      <td className="py-2 px-3 text-right text-emerald-400 font-bold tabular-nums">€{Math.round(row.revenue).toLocaleString()}</td>
                      <td className="py-2 px-3 text-right tabular-nums">€{Math.round(row.avg_value).toLocaleString()}</td>
                      <td className={`py-2 px-3 text-right tabular-nums ${row.cancellation_rate > 10 ? 'text-red-400 font-bold' : 'text-amber-400'}`}>
                        {row.cancellation_rate}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          {(bookingSourceData?.top_units ?? []).length > 0 && (
            <SectionCard title={t('analytics.bookings.top_units', 'Top-performing units by channel')} icon={<Hotel size={16} />}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-t-secondary text-[11px] uppercase tracking-wider">
                      <th className="text-left py-2 px-3">{t('analytics.bookings.unit', 'Unit')}</th>
                      <th className="text-left py-2 px-3">{t('analytics.bookings.channel', 'Channel')}</th>
                      <th className="text-right py-2 px-3">{t('analytics.bookings.count', 'Bookings')}</th>
                      <th className="text-right py-2 px-3">{t('analytics.bookings.revenue', 'Revenue')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-dark-border/40">
                    {(bookingSourceData?.top_units ?? []).map((row: any, i: number) => (
                      <tr key={i} className="hover:bg-dark-surface2/40">
                        <td className="py-2 px-3 text-white">{row.apartment_name}</td>
                        <td className="py-2 px-3 text-t-secondary">{row.channel}</td>
                        <td className="py-2 px-3 text-right tabular-nums">{row.bookings}</td>
                        <td className="py-2 px-3 text-right text-emerald-400 font-bold tabular-nums">€{Math.round(row.revenue).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {/* Hotel ops triad — the standard hospitality revenue-management
              metrics. Pinned at the top of the bookings tab because these
              are what GMs and revenue managers open the dashboard for.
              Reflects the same date range selector as the trend chart below. */}
          {hotelOps && hotelOps.total_rooms > 0 && (
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="bg-dark-surface rounded-xl border border-dark-border p-5">
                <div className="inline-flex p-2 rounded-lg bg-emerald-500/15 text-emerald-400 mb-3"><Hotel size={18} /></div>
                <p className="text-2xl font-bold text-white tabular-nums">{hotelOps.occupancy_pct}%</p>
                <p className="text-xs text-t-secondary mt-0.5">{t('analytics.kpis.occupancy', 'Occupancy')}</p>
                <p className="text-[10px] text-gray-600 mt-1">{t('analytics.kpis.occupancy_room_nights', { occupied: hotelOps.occupied_room_nights, available: hotelOps.available_room_nights, defaultValue: '{{occupied}} / {{available}} room-nights' })}</p>
              </div>
              <div className="bg-dark-surface rounded-xl border border-dark-border p-5">
                <div className="inline-flex p-2 rounded-lg bg-blue-500/15 text-blue-400 mb-3"><DollarSign size={18} /></div>
                <p className="text-2xl font-bold text-white tabular-nums">€{Math.round(hotelOps.adr).toLocaleString()}</p>
                <p className="text-xs text-t-secondary mt-0.5">{t('analytics.kpis.adr', 'ADR')} <span className="text-gray-600 font-normal">{t('analytics.kpis.adr_sub', '— Avg Daily Rate')}</span></p>
                <p className="text-[10px] text-gray-600 mt-1">{t('analytics.kpis.adr_hint', 'Revenue per occupied night')}</p>
              </div>
              <div className="bg-dark-surface rounded-xl border border-dark-border p-5">
                <div className="inline-flex p-2 rounded-lg bg-purple-500/15 text-purple-400 mb-3"><Zap size={18} /></div>
                <p className="text-2xl font-bold text-white tabular-nums">€{Math.round(hotelOps.revpar).toLocaleString()}</p>
                <p className="text-xs text-t-secondary mt-0.5">{t('analytics.kpis.revpar', 'RevPAR')} <span className="text-gray-600 font-normal">{t('analytics.kpis.revpar_sub', '— Revenue per Available Room')}</span></p>
                <p className="text-[10px] text-gray-600 mt-1">{t('analytics.kpis.revpar_hint', 'Occupancy × ADR — combined')}</p>
              </div>
              <div className="bg-dark-surface rounded-xl border border-dark-border p-5">
                <div className="inline-flex p-2 rounded-lg bg-amber-500/15 text-amber-400 mb-3"><DollarSign size={18} /></div>
                <p className="text-2xl font-bold text-white tabular-nums">€{Math.round(hotelOps.revenue).toLocaleString()}</p>
                <p className="text-xs text-t-secondary mt-0.5">{t('analytics.kpis.window_revenue', 'Window Revenue')}</p>
                <p className="text-[10px] text-gray-600 mt-1">{hotelOps.window_from} → {hotelOps.window_to}</p>
              </div>
            </div>
          )}
          {hotelOps && hotelOps.total_rooms === 0 && (
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-sm text-amber-200">
              <AlertTriangle size={14} className="inline -mt-0.5 mr-2" />
              {t('analytics.hotel_ops_empty', 'Configure your room inventory in Settings → Booking (or sync apartments from Smoobu) to see occupancy, ADR and RevPAR.')}
            </div>
          )}

          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            {[
              { key: 'revenue_month', label: t('analytics.kpis.revenue_month', 'Revenue (Month)'), value: kpis ? `$${Number(kpis.revenue_this_month).toLocaleString()}` : '—', icon: <DollarSign size={18} />, color: 'text-success', bg: 'bg-success/15' },
              { key: 'active_stays', label: t('analytics.kpis.active_stays', 'Active Stays'), value: kpis?.active_stays ?? '—', icon: <Hotel size={18} />, color: 'text-blue-400', bg: 'bg-blue-500/15' },
              { key: 'liability', label: t('analytics.kpis.liability', 'Liability'), value: kpis ? `$${Number(kpis.point_liability_currency).toLocaleString()}` : '—', icon: <AlertTriangle size={18} />, color: 'text-amber-400', bg: 'bg-amber-500/15' },
              { key: 'redemption_rate', label: t('analytics.kpis.redemption_rate', 'Redemption Rate'), value: `${kpis?.redemption_rate ?? 0}%`, icon: <Zap size={18} />, color: 'text-purple-400', bg: 'bg-purple-500/15' },
            ].map(m => (
              <div key={m.key} className="bg-dark-surface rounded-xl border border-dark-border p-5">
                <div className={`inline-flex p-2 rounded-lg ${m.bg} ${m.color} mb-3`}>{m.icon}</div>
                <p className="text-2xl font-bold text-white">{m.value}</p>
                <p className="text-xs text-t-secondary mt-0.5">{m.label}</p>
              </div>
            ))}
          </div>

          <Card>
            <div className="flex items-center justify-between mb-5">
              <div><h3 className="text-base font-semibold text-white">{t('analytics.cards.booking_trends', 'Booking Trends')}</h3><p className="text-xs text-t-muted mt-0.5">{t('analytics.cards.booking_trends_sub', 'Daily bookings and revenue')}</p></div>
              <div className="flex gap-1 bg-dark-surface2 rounded-lg p-1">
                {BOOKING_RANGES.map(r => (
                  <button key={r.days} onClick={() => setBookingDays(r.days)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all ${bookingDays === r.days ? 'bg-primary-600 text-on-primary shadow-xs' : 'text-t-secondary hover:text-white'}`}>
                    {t(`analytics.ranges.${r.labelKey}`)}
                  </button>
                ))}
              </div>
            </div>
            <ResponsiveContainer width="100%" height={300}>
              <ComposedChart data={bookingTrends ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => v?.slice(5) ?? v} />
                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: CH.tick }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => `$${v >= 1000 ? (v/1000).toFixed(0) + 'k' : v}`} />
                <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} formatter={(v: any, name: any, item: any) => [item?.dataKey === 'revenue' ? `$${Number(v).toLocaleString()}` : v, name]} />
                <Legend formatter={CH.legendText} />
                <Bar yAxisId="left" dataKey="bookings" fill="#6366f1" radius={[3, 3, 0, 0]} name={t('analytics.series.bookings', 'Bookings')} />
                <Line yAxisId="right" type="monotone" dataKey="revenue" stroke="#32d74b" strokeWidth={2} dot={false} name={t('analytics.series.revenue', 'Revenue')} />
              </ComposedChart>
            </ResponsiveContainer>
          </Card>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><TrendingUp size={16} className="text-success" /> {t('analytics.cards.monthly_revenue', 'Monthly Revenue Trend')}</h3>
              <ResponsiveContainer width="100%" height={250}>
                <AreaChart data={revenueTrend ?? []}>
                  <defs>
                    <linearGradient id="gRevenue" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#32d74b" stopOpacity={0.25} /><stop offset="95%" stopColor="#32d74b" stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: CH.tick }} />
                  <YAxis tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => `$${(v/1000).toFixed(0)}k`} />
                  <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} formatter={(v: any) => `$${Number(v).toLocaleString()}`} />
                  <Area type="monotone" dataKey="revenue" stroke="#32d74b" strokeWidth={2} fill="url(#gRevenue)" name={t('analytics.series.revenue', 'Revenue')} />
                </AreaChart>
              </ResponsiveContainer>
            </Card>

            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><Hotel size={16} className="text-purple-400" /> {t('analytics.cards.revenue_by_room_type', 'Revenue by Room Type')}</h3>
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={revenue ?? []} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => `$${(v/1000).toFixed(0)}k`} />
                  <YAxis dataKey="room_type" type="category" tick={{ fontSize: 11, fill: CH.tick }} width={85} />
                  <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} formatter={(v: any) => `$${Number(v).toLocaleString()}`} />
                  <Bar dataKey="revenue" fill="#8b5cf6" radius={[0, 4, 4, 0]} name={t('analytics.series.revenue', 'Revenue')} />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          </div>

          <Card>
            <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><Clock size={16} className="text-blue-400" /> {t('analytics.cards.booking_metrics', 'Booking Metrics Over Time')}</h3>
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={bookingMetrics ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: CH.tick }} />
                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: CH.tick }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => `$${v}`} />
                <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} formatter={(v: any, name: any, item: any) => [item?.dataKey === 'avg_spend' ? `$${Number(v).toLocaleString()}` : v, name]} />
                <Legend formatter={CH.legendText} />
                <Bar yAxisId="left" dataKey="avg_nights" fill="#6366f1" opacity={0.7} radius={[3, 3, 0, 0]} name={t('analytics.series.avg_nights', 'Avg Nights')} />
                <Line yAxisId="right" type="monotone" dataKey="avg_spend" stroke="#f59e0b" strokeWidth={2.5} dot={{ r: 3, fill: '#f59e0b' }} name={t('analytics.series.avg_spend', 'Avg Spend')} />
                <Line yAxisId="left" type="monotone" dataKey="bookings" stroke="#32d74b" strokeWidth={2} dot={false} name={t('analytics.series.bookings', 'Bookings')} />
              </ComposedChart>
            </ResponsiveContainer>
          </Card>
        </>
      )}

      {/* CRM Pipeline tab removed — Reports embedded under the Leads tab carries the funnel, forecast, lost-reason breakdown, owner scoreboard and company LTV cards. */}

      {/* ════════════════ VENUES & GUESTS TAB ════════════════ */}
      {activeTab === 'venues' && (
        <>
          {/* Venue Utilization + Revenue */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><MapPin size={16} className="text-success" /> {t('analytics.cards.venue_utilization', 'Venue Utilization by Type')}</h3>
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={venueUtil ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                  <XAxis dataKey="venue_type" tick={{ fontSize: 11, fill: CH.tick }} />
                  <YAxis tick={{ fontSize: 11, fill: CH.tick }} />
                  <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} />
                  <Legend formatter={CH.legendText} />
                  <Bar dataKey="bookings" fill="#6366f1" radius={[4, 4, 0, 0]} name={t('analytics.series.bookings', 'Bookings')} />
                </BarChart>
              </ResponsiveContainer>
            </Card>

            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><DollarSign size={16} className="text-amber-400" /> {t('analytics.cards.venue_revenue_split', 'Venue Revenue Split')}</h3>
              <div className="flex gap-6 items-center">
                <ResponsiveContainer width="45%" height={220}>
                  <PieChart>
                    <Pie data={venueUtil ?? []} dataKey="revenue" nameKey="venue_type" cx="50%" cy="50%" innerRadius={50} outerRadius={85}>
                      {(venueUtil ?? []).map((_: any, i: number) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} formatter={(v: any) => `$${Number(v).toLocaleString()}`} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex-1 space-y-2">
                  {(venueUtil ?? []).map((v: any, i: number) => (
                    <div key={v.venue_type} className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                      <span className="text-xs text-hx-e0e0e0 flex-1 capitalize">{v.venue_type}</span>
                      <span className="text-xs text-t-muted">${Number(v.revenue).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          </div>

          {/* Occupancy Trend */}
          <Card>
            <div className="flex items-center justify-between mb-5">
              <div><h3 className="text-base font-semibold text-white">{t('analytics.cards.occupancy_rate', 'Occupancy Rate')}</h3><p className="text-xs text-t-muted mt-0.5">{t('analytics.cards.occupancy_rate_sub', 'Property occupancy over time')}</p></div>
              <div className="flex gap-1 bg-dark-surface2 rounded-lg p-1">
                {CRM_PERIOD_OPTIONS.map(p => (
                  <button key={p.value} onClick={() => setCrmPeriod(p.value)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${crmPeriod === p.value ? 'bg-primary-600 text-on-primary shadow-xs' : 'text-t-secondary hover:text-white'}`}>
                    {t(`analytics.periods.${p.labelKey}`)}
                  </button>
                ))}
              </div>
            </div>
            <ResponsiveContainer width="100%" height={280}>
              <ComposedChart data={occupancy ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                <XAxis dataKey="period" tick={{ fontSize: 11, fill: CH.tick }} />
                <YAxis tick={{ fontSize: 11, fill: CH.tick }} tickFormatter={(v) => `${v}%`} />
                <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} formatter={(v: any, name: any) => [name === 'occupancy_rate' ? `${v}%` : Number(v).toLocaleString(), name === 'occupancy_rate' ? t('analytics.series.occupancy_pct', 'Occupancy %') : name]} />
                <Bar dataKey="occupancy_rate" fill="#6366f1" radius={[4, 4, 0, 0]} name={t('analytics.series.occupancy_pct', 'Occupancy %')} opacity={0.7} />
                <Line type="monotone" dataKey="occupancy_rate" stroke="#c9a84c" strokeWidth={2.5} dot={{ r: 3, fill: '#c9a84c' }} name={t('analytics.series.trend', 'Trend')} />
              </ComposedChart>
            </ResponsiveContainer>
          </Card>

          {/* VIP Distribution + Nationalities */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><UserCheck size={16} className="text-amber-400" /> {t('analytics.cards.vip_distribution', 'VIP Level Distribution')}</h3>
              <div className="flex gap-6 items-center">
                <ResponsiveContainer width="45%" height={220}>
                  <PieChart>
                    <Pie data={vipDist ?? []} dataKey="count" nameKey="level" cx="50%" cy="50%" innerRadius={50} outerRadius={85}>
                      {(vipDist ?? []).map((_: any, i: number) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex-1 space-y-2">
                  {(vipDist ?? []).map((v: any, i: number) => (
                    <div key={v.level} className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                      <span className="text-xs text-hx-e0e0e0 flex-1">{v.level}</span>
                      <span className="text-xs font-semibold text-white">{v.count}</span>
                      <span className="text-xs text-t-muted">${Number(v.revenue).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            </Card>

            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><Globe size={16} className="text-blue-400" /> {t('analytics.cards.guest_nationalities', 'Guest Nationalities')}</h3>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={(nationality ?? []).slice(0, 10)} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: CH.tick }} />
                  <YAxis dataKey="nationality" type="category" tick={{ fontSize: 11, fill: CH.tick }} width={80} />
                  <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} labelStyle={CH.label} />
                  <Bar dataKey="count" fill="#06b6d4" radius={[0, 4, 4, 0]} name={t('analytics.series.guests', 'Guests')} />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          </div>

          {/* VIP Revenue Radar */}
          {(vipDist ?? []).length > 0 && (
            <Card>
              <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2"><Award size={16} className="text-purple-400" /> {t('analytics.cards.vip_revenue_impact', 'VIP Revenue Impact')}</h3>
              <ResponsiveContainer width="100%" height={300}>
                <RadarChart data={vipDist ?? []}>
                  <PolarGrid stroke={CH.grid} />
                  <PolarAngleAxis dataKey="level" tick={{ fontSize: 11, fill: CH.tick }} />
                  <PolarRadiusAxis tick={{ fontSize: 10, fill: CH.tickDim }} />
                  <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} />
                  <Radar name={t('analytics.series.revenue', 'Revenue')} dataKey="revenue" stroke="#c9a84c" fill="#c9a84c" fillOpacity={0.2} />
                  <Radar name={t('analytics.series.guests', 'Guests')} dataKey="count" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.2} />
                  <Legend formatter={CH.legendText} />
                </RadarChart>
              </ResponsiveContainer>
            </Card>
          )}
        </>
      )}

      {/* ════════════════ CHAT TAB ════════════════
          Stats moved out of /engagement so the operational page stays
          focused on the conversation feed. Same /v1/admin/engagement/kpis
          endpoint powers both. */}
      {activeTab === 'chat' && (
        <div className="space-y-6">
          {/* The four small KPI tiles (Online now / Leads / Unanswered /
              AI handled today) were removed per user request — they
              read as operational, not analytical. Engagement feed is
              still one click away. */}
          <div className="text-xs text-t-secondary">
            <Link to="/engagement" className="text-primary-400 hover:underline">{t('analytics.chat.open_engagement', 'Open the Engagement feed →')}</Link>
          </div>

          {/* AI Cost & Call Volume card removed per user request.
              The same series is still available on Settings → AI Usage
              for admins who need it. */}

          {/* Channel insights (2026-06-12) — where chat visitors come from,
              what intents they bring, AI-handled vs human-handled split,
              top entry pages. Uses the shared channelDays range chip. */}
          <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-dark-border">
            <span className="text-xs font-semibold text-t-secondary uppercase tracking-wider">{t('analytics.range', 'Range')}</span>
            {CHANNEL_RANGES.map(r => (
              <button
                key={r.days}
                onClick={() => setChannelDays(r.days)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  channelDays === r.days ? 'bg-primary-600 text-on-primary' : 'bg-dark-surface border border-dark-border text-t-secondary hover:text-white hover:bg-dark-surface2'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* AI vs Human handled */}
            <SectionCard title={t('analytics.chat.ai_vs_human', 'AI vs human handled')} icon={<Bot size={16} />}>
              {(() => {
                const ai = chatChannelData?.ai_handled ?? 0
                const human = chatChannelData?.human_handled ?? 0
                const total = ai + human
                if (total === 0) {
                  return <div className="text-center text-t-secondary py-8 text-sm">
                    {t('analytics.chat.no_conversations', 'No chat conversations in this range. If you expect data, try a wider range or check the brand filter.')}
                  </div>
                }
                const aiPct = Math.round((ai * 100) / total)
                const humanPct = 100 - aiPct
                return (
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between text-sm mb-1">
                        <span className="text-blue-400 flex items-center gap-1"><Bot size={13} /> AI</span>
                        <span className="text-white font-bold tabular-nums">{ai.toLocaleString()} ({aiPct}%)</span>
                      </div>
                      <div className="h-2 bg-dark-surface2 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-500 rounded-full transition-all" style={{ width: `${aiPct}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-sm mb-1">
                        <span className="text-emerald-400 flex items-center gap-1"><UserCheck size={13} /> Human</span>
                        <span className="text-white font-bold tabular-nums">{human.toLocaleString()} ({humanPct}%)</span>
                      </div>
                      <div className="h-2 bg-dark-surface2 rounded-full overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${humanPct}%` }} />
                      </div>
                    </div>
                    <div className="text-[11px] text-t-secondary pt-2 border-t border-dark-border">
                      {t('analytics.chat.total', 'Total conversations')}: <span className="text-white font-semibold">{total.toLocaleString()}</span>
                    </div>
                  </div>
                )
              })()}
            </SectionCard>

            {/* By-channel pie */}
            <SectionCard title={t('analytics.chat.by_channel', 'By channel')} icon={<MessageCircle size={16} />}>
              {(() => {
                const channels = (chatChannelData?.by_channel ?? []).filter((c: any) => (c.conversations || 0) > 0)
                if (channels.length === 0) {
                  return <div className="text-center text-t-secondary py-12 text-sm">{t('analytics.chat.no_channels', 'No chat channels active in this range.')}</div>
                }
                return (
                  <ResponsiveContainer width="100%" height={200}>
                    <PieChart>
                      <Pie
                        data={channels.map((c: any) => ({ name: c.channel || 'widget', value: c.conversations }))}
                        dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={70}
                        label={CH.pieLabel((d: any) => d.name)}
                      >
                        {channels.map((_: any, i: number) => (
                          <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} />
                    </PieChart>
                  </ResponsiveContainer>
                )
              })()}
            </SectionCard>

            {/* Intent breakdown */}
            <SectionCard title={t('analytics.chat.by_intent', 'By intent')} icon={<Sparkles size={16} />}>
              {(() => {
                const intents = (chatChannelData?.by_intent ?? []).filter((r: any) => (r.conversations || 0) > 0)
                if (intents.length === 0) {
                  return <div className="text-center text-t-secondary py-12 text-sm">{t('analytics.chat.no_intents', 'No conversations to classify yet. EngagementAi tags intent lazily — open a conversation to populate.')}</div>
                }
                const total = intents.reduce((sum: number, r: any) => sum + r.conversations, 0)
                return (
                  <div className="space-y-1.5">
                    {intents.slice(0, 7).map((row: any, i: number) => {
                      const pct = (row.conversations * 100) / total
                      return (
                        <div key={i}>
                          <div className="flex items-center justify-between text-xs mb-0.5">
                            <span className="text-white capitalize">{(row.intent || 'untagged').replace(/_/g, ' ')}</span>
                            <span className="text-t-secondary tabular-nums">{row.conversations} ({pct.toFixed(0)}%)</span>
                          </div>
                          <div className="h-1.5 bg-dark-surface2 rounded-full overflow-hidden">
                            <div className="h-full bg-primary-500 rounded-full" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )
              })()}
            </SectionCard>
          </div>

          {/* Visitor referrers + top entry pages */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SectionCard title={t('analytics.chat.referrers', 'Where chat visitors come from')} icon={<Globe size={16} />}>
              {(() => {
                const data = (chatChannelData?.visitor_referrers ?? [])
                  .filter((r: any) => (r.conversations || 0) > 0)
                  .map((r: any) => ({ ...r, label: channelLabel(r.channel) }))
                if (data.length === 0) {
                  return <div className="text-center text-t-secondary py-12 text-sm">{t('analytics.chat.no_referrers', 'No chat sessions linked to visitor referrers yet.')}</div>
                }
                return (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={data} layout="vertical" margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={CH.grid} />
                      <XAxis type="number" stroke={CH.tick} tick={CH.label} />
                      <YAxis dataKey="label" type="category" stroke={CH.tick} tick={CH.label} width={90} />
                      <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} cursor={{ fill: CH.cursor }} />
                      <Bar dataKey="conversations" name="Conversations" radius={[0, 4, 4, 0]}>
                        {data.map((r: any, i: number) => (
                          <Cell key={i} fill={channelColor(r.channel)} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )
              })()}
            </SectionCard>

            <SectionCard title={t('analytics.chat.top_pages', 'Top chat-entry pages')} icon={<Globe size={16} />}>
              <div className="overflow-x-auto -mx-2">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-t-secondary text-[11px] uppercase tracking-wider">
                      <th className="text-left py-2 px-2">{t('analytics.chat.page', 'Page')}</th>
                      <th className="text-right py-2 px-2">{t('analytics.chat.conversations', 'Conv.')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-dark-border/40">
                    {(chatChannelData?.top_entry_pages ?? []).length === 0 && (
                      <tr><td colSpan={2} className="py-6 text-center text-t-secondary text-xs">{t('analytics.chat.no_pages', 'No chat sessions captured page_url in this range.')}</td></tr>
                    )}
                    {(chatChannelData?.top_entry_pages ?? []).map((row: any, i: number) => (
                      <tr key={i} className="hover:bg-dark-surface2/40">
                        <td className="py-2 px-2 text-white truncate max-w-xs" title={row.page_url}>{row.page_url}</td>
                        <td className="py-2 px-2 text-right text-emerald-400 font-bold tabular-nums">{row.conversations}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          </div>

          {/* Deeper chatbot analytics — conversation volume, AI resolution
              rate, lead capture, intent breakdown, top pages, etc.
              Relocated from /chatbot-setup → Analytics tab. */}
          <div className="pt-2 border-t border-dark-border">
            <Suspense fallback={<div className="text-center text-t-muted py-12">{t('analytics.loading', 'Loading…')}</div>}>
              <ChatbotAnalytics />
            </Suspense>
          </div>
        </div>
      )}

      {/* ════════════════ LEADS TAB ════════════════
          Same /v1/admin/inquiries/kpis endpoint that used to populate the
          KPI strip on /inquiries. PipelineInsights (the deeper analytics
          card) is rendered on /reports — link out from here. */}
      {activeTab === 'leads' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4">
            {[
              { key: 'total',     label: t('analytics.leads.total', 'Total Leads'),      icon: <Users size={18} />,         tint: 'text-blue-400',    bg: 'bg-blue-500/15',    value: leadsKpis?.total ?? 0,            delta: leadsKpis?.total_delta_pct, sub: t('analytics.leads.vs_last_month', 'vs last month') },
              { key: 'due',       label: t('analytics.leads.due_today', 'Due Today'),    icon: <Clock size={18} />,         tint: 'text-amber-400',   bg: 'bg-amber-500/15',   value: leadsKpis?.due_today ?? 0 },
              { key: 'overdue',   label: t('analytics.leads.overdue', 'Overdue'),        icon: <AlertTriangle size={18} />, tint: 'text-red-400',     bg: 'bg-red-500/15',     value: leadsKpis?.overdue ?? 0 },
              { key: 'value',     label: t('analytics.leads.est_value', 'Estimated Value'), icon: <DollarSign size={18} />, tint: 'text-emerald-400', bg: 'bg-emerald-500/15', value: leadsKpis?.estimated_value ?? 0, money: true },
              { key: 'new',       label: t('analytics.leads.new_this_week', 'New This Week'), icon: <Sparkles size={18} />, tint: 'text-purple-400',  bg: 'bg-purple-500/15',  value: leadsKpis?.new_this_week ?? 0,    delta: leadsKpis?.new_delta_pct, sub: t('analytics.leads.vs_last_week', 'vs last week') },
            ].map(c => (
              <Card key={c.key}>
                <div className="flex items-start justify-between mb-3">
                  <span className="text-[11px] uppercase tracking-wider text-t-secondary">{c.label}</span>
                  <div className={`p-2 rounded-lg ${c.bg} ${c.tint}`}>{c.icon}</div>
                </div>
                <p className="text-3xl font-bold text-white tabular-nums">
                  {c.money ? (leadsKpis?.open_value ? reportingValue(leadsKpis.open_value, i18n.language) : '—') : Number(c.value).toLocaleString()}
                </p>
                {c.delta != null && (
                  <div className={`flex items-center gap-1 text-[11px] mt-1 ${c.delta >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    {c.delta >= 0 ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                    <span className="font-semibold">{Math.abs(c.delta)}%</span>
                    <span className="text-t-secondary">{c.sub}</span>
                  </div>
                )}
              </Card>
            ))}
          </div>
          <div className="text-xs text-t-secondary">
            <Link to="/inquiries" className="text-primary-400 hover:underline">{t('analytics.leads.open_pipeline', 'Open the Leads pipeline →')}</Link>
          </div>

          {/* Win rate by source + Avg value by source — twin chart row.
              Win rate uses horizontal bars sorted by total volume so
              high-volume-low-conversion sources flag themselves. */}
          {leadsDeep && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <h3 className="text-sm font-semibold text-white mb-1">{t('analytics.leads.win_rate_by_source', 'Win Rate by Source')}</h3>
                <p className="text-[11px] text-t-secondary mb-3">{t('analytics.leads.win_rate_sub', 'Conversion % per source (last 30 days)')}</p>
                {leadsDeep.win_rate_by_source?.length > 0 ? (
                  <div className="space-y-2">
                    {leadsDeep.win_rate_by_source.map((r: any, i: number) => (
                      <div key={r.source} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="text-t-secondary tabular-nums w-5">#{i + 1}</span>
                            <span className="text-white font-medium truncate">{r.source}</span>
                          </span>
                          <span className="flex items-center gap-3 shrink-0">
                            <span className="text-t-secondary tabular-nums text-[11px]">{r.won}/{r.total}</span>
                            <span className={`font-bold tabular-nums w-12 text-right ${r.win_rate >= 30 ? 'text-emerald-400' : r.win_rate >= 15 ? 'text-amber-400' : 'text-red-400'}`}>
                              {r.win_rate}%
                            </span>
                          </span>
                        </div>
                        <div className="h-1.5 bg-dark-hover rounded-full overflow-hidden">
                          <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(r.win_rate, 100)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-t-secondary text-sm py-4 text-center">{t('analytics.leads.no_source_data', 'No source data yet')}</p>
                )}
              </Card>

              <Card>
                <h3 className="text-sm font-semibold text-white mb-1">{t('analytics.leads.avg_value_by_source', 'Avg Deal Value by Source')}</h3>
                <p className="text-[11px] text-t-secondary mb-3">{t('analytics.leads.avg_value_sub', 'Where the big-ticket leads come from')}</p>
                {leadsDeep.avg_value_by_source?.length > 0 ? (
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={leadsDeep.avg_value_by_source} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={CH.gridAlt} />
                      <XAxis type="number" tick={{ fontSize: 10, fill: CH.tick }} tickFormatter={v => `$${v >= 1000 ? (v/1000).toFixed(0) + 'k' : v}`} />
                      <YAxis type="category" dataKey="source" tick={{ fontSize: 10, fill: CH.tick2 }} width={90} />
                      <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} formatter={(v: any) => `$${Number(v).toLocaleString()}`} />
                      <Bar dataKey="avg_value" name={t('analytics.leads.avg_value', 'Avg value')} fill="#c9a84c" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-t-secondary text-sm py-4 text-center">{t('analytics.leads.no_value_data', 'No value data yet')}</p>
                )}
              </Card>
            </div>
          )}

          {/* Avg deal value by owner + Activity per owner */}
          {leadsDeep && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <h3 className="text-sm font-semibold text-white mb-1">{t('analytics.leads.avg_value_by_owner', 'Avg Deal Value by Owner')}</h3>
                <p className="text-[11px] text-t-secondary mb-3">{t('analytics.leads.avg_value_owner_sub', 'Top reps by average ticket')}</p>
                {leadsDeep.avg_value_by_owner?.length > 0 ? (
                  <div className="space-y-2">
                    {leadsDeep.avg_value_by_owner.map((r: any, i: number) => {
                      const max = leadsDeep.avg_value_by_owner[0]?.avg_value || 1
                      return (
                        <div key={r.owner} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="text-t-secondary tabular-nums w-5">#{i + 1}</span>
                              <span className="text-white font-medium truncate">{r.owner}</span>
                            </span>
                            <span className="flex items-center gap-3 shrink-0">
                              <span className="text-t-secondary tabular-nums text-[11px]">{r.count} {r.count === 1 ? 'deal' : 'deals'}</span>
                              <span className="text-amber-400 font-bold tabular-nums">${Number(r.avg_value).toLocaleString()}</span>
                            </span>
                          </div>
                          <div className="h-1.5 bg-dark-hover rounded-full overflow-hidden">
                            <div className="h-full bg-amber-500 rounded-full" style={{ width: `${(r.avg_value / max) * 100}%` }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-t-secondary text-sm py-4 text-center">{t('analytics.leads.no_owner_value_data', 'No owner data yet')}</p>
                )}
              </Card>

              <Card>
                <h3 className="text-sm font-semibold text-white mb-1">{t('analytics.leads.activity_per_owner', 'Activity Volume by Owner')}</h3>
                <p className="text-[11px] text-t-secondary mb-3">{t('analytics.leads.activity_sub', 'Calls, emails, meetings, notes logged (last 30 days)')}</p>
                {leadsDeep.activity_by_owner?.length > 0 ? (
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={leadsDeep.activity_by_owner} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={CH.gridAlt} />
                      <XAxis dataKey="owner" tick={{ fontSize: 10, fill: CH.tick2 }}
                        interval={0} angle={-20} textAnchor="end" height={60} />
                      <YAxis tick={{ fontSize: 10, fill: CH.tick }} />
                      <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} cursor={{ fill: CH.cursor }} />
                      <Legend wrapperStyle={{ fontSize: 11, color: CH.tick }} formatter={CH.legendText} />
                      <Bar dataKey="calls"    name={t('analytics.leads.calls', 'Calls')}       stackId="a" fill="#22c55e" />
                      <Bar dataKey="emails"   name={t('analytics.leads.emails', 'Emails')}     stackId="a" fill="#3b82f6" />
                      <Bar dataKey="meetings" name={t('analytics.leads.meetings', 'Meetings')} stackId="a" fill="#f59e0b" />
                      <Bar dataKey="notes"    name={t('analytics.leads.notes', 'Notes')}       stackId="a" fill="#8b5cf6" />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-t-secondary text-sm py-4 text-center">{t('analytics.leads.no_activity_data', 'No activity logged yet')}</p>
                )}
              </Card>
            </div>
          )}

          {/* Sales reporting deep dive — funnel, forecast, lost-reason
              breakdown, owner scoreboard, company LTV. Previously the
              standalone /reports page. */}
          <div className="pt-2 border-t border-dark-border">
            <Suspense fallback={<div className="text-center text-t-muted py-12">{t('analytics.loading', 'Loading…')}</div>}>
              <Reports />
            </Suspense>
          </div>
        </div>
      )}

      {/* ════════════════ DEALS TAB ════════════════
          Mirrors the /v1/admin/deals/kpis shape from the Deals page.
          KPI grid moved here so /deals stays a focused workflow page. */}
      {activeTab === 'deals' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
            {[
              { key: 'total',  label: t('analytics.deals.total', 'Total Deals'),                icon: <Package size={16} />,        tint: 'text-blue-400',    bg: 'bg-blue-500/15',    value: dealsKpis?.total ?? 0, sub: t('analytics.deals.all_active', 'All active deals') },
              { key: 'await',  label: t('analytics.deals.awaiting_payment', 'Awaiting Payment'), icon: <CreditCard size={16} />,    tint: 'text-amber-400',   bg: 'bg-amber-500/15',   value: dealsKpis?.awaiting_payment?.count ?? 0, sub: dealsKpis?.awaiting_payment?.value != null ? `$${Number(dealsKpis.awaiting_payment.value).toLocaleString()}` : '' },
              { key: 'prep',   label: t('analytics.deals.preparation', 'Preparation'),          icon: <Settings2 size={16} />,      tint: 'text-purple-400',  bg: 'bg-purple-500/15',  value: dealsKpis?.design_needed?.count ?? 0,    sub: dealsKpis?.design_needed?.value != null ? `$${Number(dealsKpis.design_needed.value).toLocaleString()}` : '' },
              { key: 'prog',   label: t('analytics.deals.in_progress', 'In Progress'),          icon: <PlayCircle size={16} />,     tint: 'text-sky-400',     bg: 'bg-sky-500/15',     value: dealsKpis?.in_production?.count ?? 0,    sub: dealsKpis?.in_production?.value != null ? `$${Number(dealsKpis.in_production.value).toLocaleString()}` : '' },
              { key: 'ready',  label: t('analytics.deals.ready', 'Ready'),                      icon: <PackageCheck size={16} />,   tint: 'text-emerald-400', bg: 'bg-emerald-500/15', value: dealsKpis?.ready_to_ship?.count ?? 0,    sub: dealsKpis?.ready_to_ship?.value != null ? `$${Number(dealsKpis.ready_to_ship.value).toLocaleString()}` : '' },
              { key: 'done',   label: t('analytics.deals.completed_month', 'Completed This Month'), icon: <CheckCircle2 size={16} />, tint: 'text-green-400',   bg: 'bg-green-500/15',   value: dealsKpis?.completed_month?.count ?? 0, sub: dealsKpis?.completed_month?.value != null ? `$${Number(dealsKpis.completed_month.value).toLocaleString()}` : '' },
            ].map(c => (
              <Card key={c.key}>
                <div className="flex items-start gap-2 mb-2">
                  <div className={`p-2 rounded-lg ${c.bg} ${c.tint}`}>{c.icon}</div>
                  <span className="text-[11px] text-t-secondary leading-tight">{c.label}</span>
                </div>
                <p className="text-2xl font-bold text-white tabular-nums">{Number(c.value).toLocaleString()}</p>
                {c.sub && <p className="text-[11px] text-t-secondary mt-1">{c.sub}</p>}
              </Card>
            ))}
          </div>
          <div className="text-xs text-t-secondary">
            <Link to="/deals" className="text-primary-400 hover:underline">{t('analytics.deals.open_deals', 'Open the Deals pipeline →')}</Link>
          </div>

          {/* Secondary KPIs derived from the deeper analytics endpoint —
              cycle time and stuck deals get their own headline tiles. */}
          {dealsAnalytics && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Card>
                <div className="flex items-start justify-between mb-3">
                  <span className="text-[11px] uppercase tracking-wider text-t-secondary">{t('analytics.deals.cycle_time', 'Avg Fulfillment Cycle')}</span>
                  <div className="p-2 rounded-lg bg-blue-500/15 text-blue-400"><Clock size={16} /></div>
                </div>
                <p className="text-3xl font-bold text-white tabular-nums">
                  {(dealsAnalytics.cycle_time_days ?? 0).toFixed(1)} <span className="text-sm font-normal text-t-secondary">{t('analytics.deals.days', 'days')}</span>
                </p>
                <p className="text-xs text-t-secondary mt-1">{t('analytics.deals.cycle_sub', 'Avg time from start to completion (last 30d)')}</p>
              </Card>
              <Card>
                <div className="flex items-start justify-between mb-3">
                  <span className="text-[11px] uppercase tracking-wider text-t-secondary">{t('analytics.deals.stuck_deals', 'Stuck Deals')}</span>
                  <div className="p-2 rounded-lg bg-red-500/15 text-red-400"><AlertTriangle size={16} /></div>
                </div>
                <p className="text-3xl font-bold text-white tabular-nums">{(dealsAnalytics.stuck_deals ?? 0).toLocaleString()}</p>
                <p className="text-xs text-t-secondary mt-1">{t('analytics.deals.stuck_sub', 'Open deals with overdue follow-up')}</p>
              </Card>
            </div>
          )}

          {/* Revenue trend — daily revenue won (completed deals) +
              count of new deals entering fulfillment. */}
          {dealsAnalytics?.revenue_trend && (
            <Card>
              <h3 className="text-sm font-semibold text-white mb-1">{t('analytics.deals.revenue_title', 'Revenue Won vs New Deals (30d)')}</h3>
              <p className="text-[11px] text-t-secondary mb-3">{t('analytics.deals.revenue_sub', 'Daily revenue from completed deals with new-deal volume overlay')}</p>
              <ResponsiveContainer width="100%" height={240}>
                <ComposedChart data={dealsAnalytics.revenue_trend.map((d: any, i: number) => ({
                  day: String(d.date).slice(5, 10),
                  revenue: d.revenue,
                  new_deals: dealsAnalytics.new_deal_trend?.[i]?.count ?? 0,
                }))} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="dealRevGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={CH.gridAlt} />
                  <XAxis dataKey="day" tick={{ fontSize: 10, fill: CH.tick }} />
                  <YAxis yAxisId="left" tick={{ fontSize: 10, fill: CH.tick }} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: CH.tick }} />
                  <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} />
                  <Legend wrapperStyle={{ fontSize: 11, color: CH.tick }} formatter={CH.legendText} />
                  <Area yAxisId="left"  type="monotone" dataKey="revenue"   name={t('analytics.deals.revenue', 'Revenue won')} stroke="#10b981" fill="url(#dealRevGrad)" strokeWidth={2} dot={false} />
                  <Line yAxisId="right" type="monotone" dataKey="new_deals" name={t('analytics.deals.new_deals', 'New deals')}   stroke="#f59e0b" strokeWidth={1.5} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </Card>
          )}

          {/* Stage distribution stacked bar + payment-status donut. */}
          {dealsAnalytics && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <h3 className="text-sm font-semibold text-white mb-3">{t('analytics.deals.stage_dist', 'Pipeline Value by Stage')}</h3>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={dealsAnalytics.stage_distribution} margin={{ top: 4, right: 4, left: -10, bottom: 0 }} >
                    <CartesianGrid strokeDasharray="3 3" stroke={CH.gridAlt} />
                    <XAxis dataKey="stage" tick={{ fontSize: 10, fill: CH.tick }}
                      tickFormatter={s => ({
                        payment_pending: 'Pay',
                        design_needed:   'Prep',
                        design_sent:     'Review',
                        in_production:   'Progress',
                        ready_to_ship:   'Ready',
                        completed:       'Done',
                        cancelled:       'Cancelled',
                      } as any)[s] ?? s} />
                    <YAxis yAxisId="left"  tick={{ fontSize: 10, fill: CH.tick }} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: CH.tick }} />
                    <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} cursor={{ fill: CH.cursor }} />
                    <Legend wrapperStyle={{ fontSize: 11, color: CH.tick }} formatter={CH.legendText} />
                    <Bar yAxisId="left"  dataKey="count"   name={t('analytics.deals.count', 'Deals')}   fill="#3b82f6" radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="right" dataKey="revenue" name={t('analytics.deals.value', 'Value $')} fill="#10b981" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </Card>

              <Card>
                <h3 className="text-sm font-semibold text-white mb-3">{t('analytics.deals.payment_dist', 'Payment Status (open deals)')}</h3>
                {dealsAnalytics.payment_distribution?.length > 0 ? (
                  <div className="flex items-center gap-4">
                    <ResponsiveContainer width="50%" height={180}>
                      <PieChart>
                        <Pie data={dealsAnalytics.payment_distribution} dataKey="count" nameKey="status"
                          cx="50%" cy="50%" outerRadius={70} innerRadius={40}>
                          {dealsAnalytics.payment_distribution.map((_: any, i: number) => (
                            <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={CH.tip} itemStyle={CH.itemStyle} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="flex-1 space-y-2">
                      {dealsAnalytics.payment_distribution.map((p: any, i: number) => (
                        <div key={p.status} className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                            <span className="text-t-secondary capitalize">{String(p.status).replace('_', ' ')}</span>
                          </span>
                          <span className="text-white font-medium">{p.count}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-t-secondary text-sm py-8 text-center">{t('analytics.deals.no_payment_data', 'No open deals')}</p>
                )}
              </Card>
            </div>
          )}

          {/* Top customers by deal revenue */}
          {dealsAnalytics?.top_customers?.length > 0 && (
            <Card>
              <h3 className="text-sm font-semibold text-white mb-3">{t('analytics.deals.top_customers', 'Top Customers by Deal Value')}</h3>
              <div className="space-y-2">
                {dealsAnalytics.top_customers.map((c: any, i: number) => {
                  const max = dealsAnalytics.top_customers[0].revenue || 1
                  return (
                    <div key={c.guest_id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="text-t-secondary tabular-nums w-5">#{i + 1}</span>
                          <span className="text-white font-medium truncate">{c.name}</span>
                          {c.company && <span className="text-t-secondary truncate">· {c.company}</span>}
                        </span>
                        <span className="flex items-center gap-3 shrink-0">
                          <span className="text-t-secondary tabular-nums">{c.deals} {c.deals === 1 ? 'deal' : 'deals'}</span>
                          <span className="text-emerald-400 font-bold tabular-nums">${Number(c.revenue).toLocaleString()}</span>
                        </span>
                      </div>
                      <div className="h-1 bg-dark-hover rounded-full overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${(c.revenue / max) * 100}%` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
