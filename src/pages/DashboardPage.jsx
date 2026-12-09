import { useCallback, useEffect, useRef, useState } from 'react'
import { applyTimeOverrides } from '../lib/shiftTimes'
import { Link } from 'react-router-dom'
import { AlarmClock, ArrowLeftRight, ChevronRight, Grid2x2Check, Plus, TriangleAlert, UserPlus } from 'lucide-react'
import Modal from '../components/Modal'
import LeaveRequestForm from '../components/LeaveRequestForm'
import LateArrivalModal from '../components/LateArrivalModal'
import OnShiftPanel from '../components/OnShiftPanel'
import ContactQuickMenu from '../components/ContactQuickMenu'
import UpcomingShiftsPanel from '../components/UpcomingShiftsPanel'
import OnCallSwitch from '../components/OnCallSwitch'
import { InstallPromptCard } from '../components/InstallApp'
import { useOnCall, onCallDate, holderName } from '../lib/onCall'
import { prefetchContactCards } from '../lib/contactCard'
import { PanelRows, PanelRow, PanelLabel } from '../components/PanelRows'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { fetchAdminAttention } from '../lib/adminAttention'
import { todayStr, addDays, formatShortDateRange } from '../lib/dateRange'
import { splitByShiftStatus } from '../lib/shiftStatus'
import { upcomingRequests, annualDaysUsedInYear, pendingRequestCount } from '../lib/leaveDashboard'
import { leaveDestination } from '../lib/myYearLinks'
import { shortLeaveTypeLabel, ANNUAL_LEAVE_ALLOWANCE } from '../lib/leaveRequests'
import UpcomingBirthdays from '../components/UpcomingBirthdays'
import DateCard, { LeaveDateRange } from '../components/DateCard'
import LeaveCard from '../components/LeaveCard'
import ProfileAvatar from '../components/ProfileAvatar'
import { useLiveRefresh } from '../lib/useLiveRefresh'

// Destinations the dashboard links out to. `MY_LEAVE` is the "My leave" tab
// of the Leave page (reachable from the Planners nav item too) — the
// dashboard's leave section is a preview of it, so every link out of that
// section lands on the same place.
const MY_LEAVE_PATH = '/leave?tab=my-leave'
const TEAM_LEAVE_PATH = '/leave?tab=team'
const LEAVE_REQUESTS_PATH = '/leave?tab=requests'
const SWAPS_PATH = '/swaps'


// How far ahead "upcoming team leave" looks, for the admin view.
const TEAM_LEAVE_LOOKAHEAD_DAYS = 7
// How far back the sick-leave panel's "recently" column looks.
const SICK_LOOKBACK_DAYS = 7
// How often an open admin Dashboard re-reads Needs attention (the rest
// refreshes every minute).
const ATTENTION_REFRESH_MS = 5 * 60 * 1000

// A row of start buttons above a dashboard's first heading: equal halves
// across a phone, right-aligned at their own width from md.
function QuickActions({ children }) {
  return <div className="flex gap-2 md:justify-end [&>*]:flex-1 md:[&>*]:flex-none">{children}</div>
}

// My Year on a phone: the desktop sidebar has it under Dashboard, but the
// tab bar stays at five, so it lives here instead — a small chip in the
// space to the right of the welcome line, which leaves the action buttons
// one row of their own.
function MyYearChip() {
  return (
    <Link to="/my-year" data-testid="dashboard-my-year" className="mt-0.5 inline-flex min-h-[36px] flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-line bg-canvas-raised px-3 text-[13px] font-semibold text-ink shadow-sm active:bg-canvas-sunken md:hidden">
      <Grid2x2Check className="h-4 w-4" aria-hidden="true" />
      My Year
    </Link>
  )
}

function SectionHeading({ children, to, linkLabel }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-sm font-semibold text-ink">{children}</h2>
      {to && (
        <Link to={to} className="whitespace-nowrap text-sm font-medium text-accent hover:text-accent-dark">
          {linkLabel} ›
        </Link>
      )}
    </div>
  )
}

// A "Needs attention" row (admin) — a whole-row link, not a sheet trigger:
// both of these are things the admin has to go and act on, so tapping one
// should land them where the acting happens.
function AttentionRow({ to, count, label }) {
  return (
    <Link to={to} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-canvas-cool">
      {/* The number and the warning sign share one fixed, centred column,
          so they line up on one axis down the card. */}
      <span className="flex items-baseline gap-2">
        {/* A row about one thing (a roster that isn't out) has no count —
            an amber warning sign holds the number's place. Amber is the
            roster's own draft colour, which is what these rows are about. */}
        {count != null
          ? <span className="min-w-[1.25rem] text-center font-display text-xl font-bold text-ink">{count}</span>
          : <span className="flex min-w-[1.25rem] justify-center self-center" aria-hidden="true"><TriangleAlert className="h-4 w-4 text-flagAmber" /></span>}
        <span className="text-sm text-ink-light">{label}</span>
      </span>
      <ChevronRight className="h-4 w-4 flex-shrink-0 text-ink-muted" aria-hidden="true" />
    </Link>
  )
}

function fullName(person) {
  return [person?.name, person?.surname].filter(Boolean).join(' ')
}

export default function DashboardPage() {
  const { profile, isAdmin, isClerk, isLocum, canSubmitLeave } = useAuth()
  const [lateOpen, setLateOpen] = useState(false)
  // 'capture' (admin, for any doctor) | 'request' (a doctor, their own) | null
  const [leaveForm, setLeaveForm] = useState(null)
  const [myLeave, setMyLeave] = useState([])
  const [myShifts, setMyShifts] = useState([])
  // The viewer's first shift after the week the panel shows.
  const [laterShift, setLaterShift] = useState(null)
  const [coworkersByKey, setCoworkersByKey] = useState({})
  // The consultant on call per date in the week ahead: { id, name }.
  const [rosterOnCallByDate, setOnCallByDate] = useState({})
  // Whoever holds the call right now (the roster's consultant, or whoever
  // it was handed to) replaces the rostered name on the current call day.
  const onCall = useOnCall()
  const onCallByDate = onCall.holder
    ? { ...rosterOnCallByDate, [onCallDate()]: { id: onCall.holder.id, name: holderName(onCall.holder) } }
    : rosterOnCallByDate
  // The contact menu open from an on-call name; tapping it again closes it.
  const [contact, setContact] = useState(null)
  const contactTriggerRef = useRef(null)
  const openContact = (target, el) => {
    if (contact && contact.key === target.key) { setContact(null); contactTriggerRef.current = null; return }
    contactTriggerRef.current = el
    setContact({ ...target, anchor: el.getBoundingClientRect() })
  }
  const closeContact = useCallback(() => { setContact(null); contactTriggerRef.current = null }, [])
  const [annualBalance, setAnnualBalance] = useState({ booked: 0, pending: 0 })
  const [phByDate, setPhByDate] = useState({})
  const [incomingSwaps, setIncomingSwaps] = useState([])
  const [swapError, setSwapError] = useState('')
  const [onLeaveNow, setOnLeaveNow] = useState([])
  const [onLeaveNext, setOnLeaveNext] = useState([])
  // Sick leave gets a panel of its own: it is unplanned, so who is off sick
  // now and who has just been is a different question from planned leave.
  const [sickNow, setSickNow] = useState([])
  const [sickRecent, setSickRecent] = useState([])
  const [pendingLeaveCount, setPendingLeaveCount] = useState(0)
  // The rest of Needs attention — see lib/adminAttention.js.
  const [attentionItems, setAttentionItems] = useState([])
  const [onShiftNow, setOnShiftNow] = useState([])
  const [startingSoon, setStartingSoon] = useState([])
  const [loading, setLoading] = useState(true)
  // This month's roster, for "View roster" (opens on today, as an admin's).
  const [currentRosterId, setCurrentRosterId] = useState(null)

  useEffect(() => {
    if (!profile?.id) return
    if (isAdmin) loadAdminWidgets()
    else if (isClerk) loadClerkWidgets()
    else if (isLocum) loadLocumWidgets()
    else loadDoctorWidgets()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadAdminWidgets/loadClerkWidgets/loadLocumWidgets/loadDoctorWidgets are redefined every render; including them would refetch in a loop
  }, [profile?.id, isAdmin, isClerk, isLocum])

  // The same load again, quietly, whenever the page comes back into view
  // and once a minute while it stays there — so leave captured or a shift
  // changed elsewhere shows up without a reload. `silent` skips the loading
  // state: this runs under a dashboard someone is reading.
  // The admin's Needs attention list is about ten reads of its own and
  // changes slowly, so the once-a-minute pass leaves it out; it has its own
  // refresh below.
  useLiveRefresh(() => {
    if (isAdmin) loadAdminWidgets({ silent: true, attention: false })
    else if (isClerk) loadClerkWidgets({ silent: true })
    else if (isLocum) loadLocumWidgets({ silent: true })
    else loadDoctorWidgets({ silent: true })
  }, { enabled: Boolean(profile?.id) })

  // Needs attention: every 5 minutes, and on return to the app.
  useLiveRefresh(() => { loadAdminAttention() }, { intervalMs: ATTENTION_REFRESH_MS, enabled: Boolean(profile?.id) && isAdmin })

  // roster_entries RLS restricts non-admins to published-roster rows only
  // (roster_entries_select: rm.status = 'published' OR is_admin()), so this
  // own-shifts query is published-only by construction, not just by app
  // convention -- a draft assignment never comes back here even if the
  // profile_id matches. Scoped to the week ahead (today through +6 days)
  // rather than "next 10 shifts", per the dashboard's own framing.
  //
  // is_night_shift comes back with the row because it decides the shift
  // card's time-panel colour — the one thing that must never be inferred
  // from the shift code or start hour.
  async function loadOwnUpcomingShifts() {
    const { data } = await supabase
      .from('roster_entries')
      .select('date, roster_month_id, profile_id, start_time_override, end_time_override, shift_type:shift_types(code, label, start_time, end_time, day_type, is_night_shift)')
      .eq('profile_id', profile.id)
      .gte('date', todayStr())
      .lte('date', addDays(todayStr(), 6))
      .order('date', { ascending: true })
    // The first shift after that week, so the panel's last day can still
    // say when the viewer is next on instead of "nothing else rostered".
    const weekEnd = addDays(todayStr(), 6)
    const { data: later } = await supabase
      .from('roster_entries')
      .select('date, roster_month_id, profile_id, start_time_override, end_time_override, shift_type:shift_types(code, label, start_time, end_time, day_type, is_night_shift)')
      .eq('profile_id', profile.id)
      .gte('date', addDays(weekEnd, 1))
      .order('date', { ascending: true })
      .limit(1)
    const next = applyTimeOverrides((later || []).filter(e => e.profile_id === profile.id && e.date > weekEnd))[0] || null
    setLaterShift(next)
    return applyTimeOverrides((data || []).filter(e => !e.profile_id || e.profile_id === profile.id))
  }

  // Everyone else on the published roster in the same window, keyed by
  // date + shift code, so a row can say who else is on that slot. Same RLS
  // as above: only published entries ever come back.
  async function loadCoworkersThisWeek() {
    // Locums in square brackets, as the paper roster writes them: one with
    // an account (role locum) or a named locum slot ("[Martin]"). An open
    // slot ("[ ]") is nobody to work with.
    const { data } = await supabase
      .from('roster_entries')
      .select('date, profile_id, is_locum, locum_name, locum_contact_id, consultant_profile_id, shift_type:shift_types(code), profile:profiles!roster_entries_profile_id_fkey(name, surname, role, phone, email_verified), consultant:profiles!roster_entries_consultant_profile_id_fkey(name, surname, phone, email_verified)')
      .gte('date', todayStr())
      .lte('date', addDays(todayStr(), 6))
    const map = {}
    // The consultant on call is a day's, carried on that day's rows.
    const onCall = {}
    const consultantProfiles = []
    const coworkerProfiles = []
    for (const row of data || []) {
      if (row.consultant_profile_id && row.consultant && !onCall[row.date]) {
        onCall[row.date] = { id: row.consultant_profile_id, name: fullName(row.consultant) }
        consultantProfiles.push({ id: row.consultant_profile_id, ...row.consultant })
      }
      if (row.profile_id === profile.id) continue
      let name = null
      if (row.profile_id && row.profile?.surname) {
        coworkerProfiles.push({ id: row.profile_id, ...row.profile })
        name = row.is_locum || row.profile.role === 'locum' ? `[${row.profile.surname}]` : row.profile.surname
      } else if (row.is_locum) {
        const raw = String(row.locum_name || '').replace(/^\[|\]$/g, '').trim()
        if (raw) name = `[${raw}]`
      }
      if (!name) continue
      const key = `${row.date}|${row.shift_type?.code}`
      // The ids say whose contact menu a tap on the name opens: an account,
      // or a locum's contact record (readable by admins only).
      ;(map[key] ||= []).push({ name, profileId: row.profile_id || null, contactId: row.profile_id ? null : (row.locum_contact_id || null) })
    }
    // Contact details in the background, so a tap on a name opens at once.
    prefetchContactCards([...consultantProfiles, ...coworkerProfiles])
    return { byKey: map, onCall }
  }

  // Annual leave this calendar year, for the leave card's "N days left ·
  // M of 22 booked · P pending" — the same figures the My leave tab shows.
  // All statuses are fetched so the pending count comes from the same rows.
  async function loadAnnualBalance() {
    const year = new Date().getFullYear()
    const { data } = await supabase
      .from('leave_requests')
      .select('date_from, date_to, annual_leave_days, leave_type, status')
      .eq('profile_id', profile.id)
      .eq('leave_type', 'annual')
      .gte('date_to', `${year}-01-01`)
      .lte('date_from', `${year}-12-31`)
    const annualRows = (data || []).filter(r => r.leave_type === 'annual')
    return {
      booked: annualDaysUsedInYear(annualRows.filter(r => r.status === 'approved'), year),
      pending: pendingRequestCount(annualRows, year),
    }
  }

  // PH/PH_weekday shift rows get a calendar-icon button showing the actual
  // holiday name — fetched over the same 7-day window as the shifts above.
  async function loadPublicHolidaysThisWeek() {
    const { data } = await supabase
      .from('public_holidays')
      .select('date, name')
      .gte('date', todayStr())
      .lte('date', addDays(todayStr(), 6))
    const map = {}
    for (const ph of data || []) map[ph.date?.slice(0, 10)] = ph.name
    return map
  }

  // Only swaps *waiting on this person* — someone else asked, and nothing
  // happens until they answer. Swaps they themselves requested (and swaps
  // already accepted, waiting on an admin) are status information, not a
  // task, and the old "either side, pending or accepted" list couldn't tell
  // the two apart: an empty-looking card and a card needing a decision
  // looked identical. Everything else about a swap lives on the Swaps page.
  async function loadIncomingSwaps() {
    const { data } = await supabase
      .from('swap_requests')
      .select(`
        id, status, requester_id, target_id,
        requester:profiles!swap_requests_requester_id_fkey(name, surname),
        requester_entry:roster_entries!swap_requests_requester_entry_id_fkey(date, shift_type:shift_types(label, start_time, end_time, is_night_shift)),
        target_entry:roster_entries!swap_requests_target_entry_id_fkey(date, shift_type:shift_types(label, start_time, end_time, is_night_shift))
      `)
      .eq('target_id', profile.id)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
    return data || []
  }

  // Accepting hands the swap to an admin for final sign-off ('accepted' is
  // "awaiting admin", not "done"); declining ends it. Either way the row
  // leaves this list, since it's no longer waiting on this person.
  async function respondToSwap(swapId, status) {
    setSwapError('')
    const { error } = await supabase.from('swap_requests').update({ status }).eq('id', swapId)
    if (error) {
      setSwapError('Couldn\'t update that swap request. Please try again.')
      return
    }
    setIncomingSwaps(prev => prev.filter(sw => sw.id !== swapId))
  }

  // Doctor sees own leave only — an intentional narrower scope than the
  // Leave Planner's "Team leave" list, which relies on RLS for the full
  // per-role view. This dashboard widget always self-filters on top of it.
  // Upcoming only (date_to >= today): leave already taken is history, and
  // the "My leave" tracker is where it's accounted for.
  async function loadDoctorWidgets({ silent = false } = {}) {
    if (!silent) setLoading(true)
    const today = todayStr()
    const now = new Date()
    const [leaveRes, shifts, coworkers, ph, swaps, annualUsed, rosterRes] = await Promise.all([
      supabase
        .from('leave_requests')
        .select('*')
        .eq('profile_id', profile.id)
        .neq('status', 'cancelled')
        .gte('date_to', today)
        .order('date_from', { ascending: true })
        .limit(10),
      loadOwnUpcomingShifts(),
      loadCoworkersThisWeek(),
      loadPublicHolidaysThisWeek(),
      loadIncomingSwaps(),
      loadAnnualBalance(),
      (async () => {
        try {
          return await supabase.from('roster_months').select('id').eq('year', now.getFullYear()).eq('month', now.getMonth() + 1).is('deleted_at', null).maybeSingle()
        } catch { return { data: null } }
      })(),
    ])
    setCurrentRosterId(rosterRes?.data?.id || null)
    setMyLeave(upcomingRequests(leaveRes.data || [], today))
    setMyShifts(shifts)
    setCoworkersByKey(coworkers.byKey)
    setOnCallByDate(coworkers.onCall)
    setPhByDate(ph)
    setIncomingSwaps(swaps)
    setAnnualBalance(annualUsed)
    setLoading(false)
  }

  // Locums can't submit leave (leave_requests RLS excludes them entirely),
  // so there's no leave widget for this role -- just their own upcoming
  // shifts on the published roster (plus swaps, which locums can do too).
  async function loadLocumWidgets({ silent = false } = {}) {
    if (!silent) setLoading(true)
    const [shifts, coworkers, ph, swaps] = await Promise.all([
      loadOwnUpcomingShifts(),
      loadCoworkersThisWeek(),
      loadPublicHolidaysThisWeek(),
      loadIncomingSwaps(),
    ])
    setMyShifts(shifts)
    setCoworkersByKey(coworkers.byKey)
    setOnCallByDate(coworkers.onCall)
    setPhByDate(ph)
    setIncomingSwaps(swaps)
    setLoading(false)
  }

  // Clerks are read-only and have no personal shifts/leave of their own —
  // this replaces the doctor "my shifts/leave" widgets with a live team
  // status view instead: who's on shift right now, who's starting within
  // the next day, and who's currently on approved leave. roster_entries
  // RLS already restricts non-admins to published rosters only, and
  // leave_requests RLS restricts a clerk to approved leave that's active
  // today — both queries below are just being explicit about the same
  // windows on top of that.
  async function loadClerkWidgets({ silent = false } = {}) {
    if (!silent) setLoading(true)
    const now = new Date()
    const today = todayStr()
    const yesterday = addDays(today, -1)
    const tomorrow = addDays(today, 1)

    const [entriesRes, leaveRes] = await Promise.all([
      supabase
        .from('roster_entries')
        .select('date, profile_id, start_time_override, end_time_override, shift_type:shift_types(code, label, start_time, end_time), profile:profiles!roster_entries_profile_id_fkey(name, surname)')
        .gte('date', yesterday)
        .lte('date', tomorrow)
        .not('profile_id', 'is', null),
      supabase
        .from('leave_requests')
        .select('*, profiles!leave_requests_profile_id_fkey(name, surname, avatar_url, color_code, pattern_type)')
        .eq('status', 'approved')
        .lte('date_from', today)
        .gte('date_to', today),
    ])

    const { active, upcoming } = splitByShiftStatus(applyTimeOverrides(entriesRes.data || []), now, 24)
    setOnShiftNow(active)
    setStartingSoon(upcoming)
    setOnLeaveNow(leaveRes.data || [])
    setLoading(false)
  }

  // Admin: counts first, names second. The "needs attention" numbers are
  // work queues (pending approvals and the rest of lib/adminAttention.js);
  // team leave is awareness. Hours warnings are not here (see below).
  // `attention: false` skips the Needs attention list (the minute refresh).
  async function loadAdminWidgets({ silent = false, attention = true } = {}) {
    if (!silent) setLoading(true)
    const today = todayStr()

    const [pendingRes, leaveRes, sickRes] = await Promise.all([
      supabase
        .from('leave_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending'),
      supabase
        .from('leave_requests')
        .select('*, profiles!leave_requests_profile_id_fkey(name, surname, avatar_url, color_code, pattern_type)')
        .eq('status', 'approved')
        .gte('date_to', today)
        .order('date_from', { ascending: true })
        .limit(50),
      // Sick leave touching today or the last SICK_LOOKBACK_DAYS days.
      // Pending counts too: sick leave is reported as it happens and is
      // often still waiting on approval while the doctor is already off.
      supabase
        .from('leave_requests')
        .select('*, profiles!leave_requests_profile_id_fkey(name, surname, avatar_url, color_code, pattern_type)')
        .eq('leave_type', 'sick')
        .in('status', ['approved', 'pending'])
        .gte('date_to', addDays(today, -SICK_LOOKBACK_DAYS))
        .lte('date_from', today)
        .order('date_from', { ascending: false })
        .limit(50),
    ])

    setPendingLeaveCount(pendingRes.count || 0)

    // Planned leave only — sick leave has its own panel below.
    const rows = (leaveRes.data || []).filter(r => r.leave_type !== 'sick')
    const lookaheadEnd = addDays(today, TEAM_LEAVE_LOOKAHEAD_DAYS)
    setOnLeaveNow(rows.filter(r => r.date_from <= today && today <= r.date_to))
    setOnLeaveNext(rows.filter(r => r.date_from > today && r.date_from <= lookaheadEnd))

    const sick = (sickRes.data || []).filter(r => r.leave_type === 'sick')
    setSickNow(sick.filter(r => r.date_from <= today && today <= r.date_to))
    // Back at work within the last week, most recent first.
    setSickRecent(sick.filter(r => r.date_to < today).sort((a, b) => b.date_to.localeCompare(a.date_to)))

    // Hours warnings (over / under contracted hours) live on the Rosters
    // list's Flags column and in Hours Summary, where they can be acted
    // on, not here.
    if (attention) await loadAdminAttention()

    setLoading(false)
  }

  // Never let this panel's extra rows take the dashboard down with them.
  async function loadAdminAttention() {
    const items = await fetchAdminAttention(new Date()).catch(() => [])
    setAttentionItems(items)
  }

  return (
    <div className="mx-auto max-w-7xl md:max-w-2xl">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-ink">
            Welcome, {profile?.name || 'there'}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {isAdmin
              ? 'Leave and hours overview for the team.'
              : isClerk
                ? 'Live team status — who\'s on shift, who\'s up next, who\'s on leave.'
                : isLocum
                  ? 'Your upcoming shifts on the published roster.'
                  : 'Here\'s what\'s happening.'}
          </p>
        </div>
        {/* Desktop has no top header: the on-call switch (consultants only)
            takes the page's top right corner. On a phone it is in the
            header beside the avatar (AppLayout). */}
        <div className="hidden flex-shrink-0 md:block"><OnCallSwitch /></div>
        {canSubmitLeave && <MyYearChip />}
      </div>
      <InstallPromptCard />

      {loading && <p className="mt-6 text-sm text-ink-muted">Loading…</p>}

      {!loading && !isAdmin && !isClerk && (
        <div className="mt-6 space-y-6">
          {/* The two things a doctor starts from here, above the first
              heading. A locum has no leave to request. */}
          <QuickActions>
            {!isLocum && (
              <button type="button" onClick={() => setLeaveForm('request')} className="btn-primary min-h-[44px] justify-center whitespace-nowrap text-sm md:min-h-0">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Request leave
              </button>
            )}
            <Link to={SWAPS_PATH} className="btn-secondary min-h-[44px] justify-center whitespace-nowrap text-sm md:min-h-0">
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              Request swap
            </Link>
          </QuickActions>
          {/* 1. Next shifts */}
          <section>
            {/* Heading sits on the plain page background; the chips get
                their own panel underneath, so the row of shift cards reads
                as one object rather than chips floating loose. Unlike the
                other sections, this one keeps its heading and its roster
                link even with nothing rostered — the week ahead being empty
                is itself worth stating under a heading, and the link out is
                exactly what someone with no shifts wants. The empty message
                sits inside the panel, in place of the chips. */}
            <SectionHeading to={currentRosterId ? `/roster/${currentRosterId}?date=${todayStr()}` : '/roster'} linkLabel="View roster">Upcoming shifts</SectionHeading>
            {myShifts.length === 0 ? (
              <p className="card p-4 text-sm text-ink-muted">No shifts in the next 7 days</p>
            ) : (
              <UpcomingShiftsPanel
                shifts={myShifts}
                laterShift={laterShift}
                coworkersByKey={coworkersByKey}
                phByDate={phByDate}
                onCallByDate={onCallByDate}
                doctorId={profile.id}
                today={todayStr()}
                onContact={openContact}
              />
            )}
            {contact && <ContactQuickMenu key={contact.key} target={contact} triggerRef={contactTriggerRef} onClose={closeContact} />}
          </section>

          {/* 2. Leave — one card, two columns (stacked on a phone): the
              annual balance on the left, the next upcoming request on the
              right. My leave has the full list; this is the summary. */}
          {!isLocum && (
            <section>
              <SectionHeading to={MY_LEAVE_PATH} linkLabel="View all leave">My leave</SectionHeading>
              <div className="card grid divide-y divide-slate-line overflow-hidden sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                <div className="p-4">
                  <p className="text-xs font-medium text-ink-muted">Annual leave · {new Date().getFullYear()}</p>
                  <p className="mt-1">
                    <span className="font-display text-3xl font-bold text-ink">{ANNUAL_LEAVE_ALLOWANCE - annualBalance.booked}</span>
                    <span className="ml-1.5 text-sm text-ink-muted">days left</span>
                  </p>
                  <div
                    className="mt-3 h-1.5 overflow-hidden rounded-full bg-canvas-sunken"
                    role="progressbar"
                    aria-label="Annual leave booked"
                    aria-valuemin={0}
                    aria-valuemax={ANNUAL_LEAVE_ALLOWANCE}
                    aria-valuenow={annualBalance.booked}
                  >
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${Math.min(100, (annualBalance.booked / ANNUAL_LEAVE_ALLOWANCE) * 100)}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-ink-muted">
                    {annualBalance.booked} of {ANNUAL_LEAVE_ALLOWANCE} booked · {annualBalance.pending} pending
                  </p>
                </div>
                <div className="p-4">
                  <p className="mb-2 text-xs font-medium text-ink-muted">Next leave</p>
                  {myLeave.length === 0 ? (
                    <p className="text-sm text-ink-muted">None booked</p>
                  ) : (
                    <>
                      {/* Opens where the request is: its planner on its first
                          day's month, or My Requests for a pending one. */}
                      {(() => {
                        const dest = leaveDestination(myLeave[0], { isAdmin, own: true, profileId: profile.id })
                        return dest ? (
                          <Link to={dest.to} aria-label={`${myLeave[0].leave_type} leave, open in ${dest.label}`} className="-m-2 block rounded-lg p-2 transition-colors hover:bg-canvas-cool active:bg-canvas-sunken" data-testid="next-leave-link">
                            <LeaveCard request={myLeave[0]} bare />
                          </Link>
                        ) : <LeaveCard request={myLeave[0]} bare />
                      })()}
                      {myLeave.length > 1 && (
                        <Link to={MY_LEAVE_PATH} className="mt-2 inline-block text-xs font-medium text-accent hover:text-accent-dark">
                          +{myLeave.length - 1} more upcoming ›
                        </Link>
                      )}
                    </>
                  )}
                </div>
              </div>
            </section>
          )}

          {leaveForm === 'request' && (
            <Modal title="Request leave" onClose={() => setLeaveForm(null)}>
              <LeaveRequestForm onCancel={() => setLeaveForm(null)} onSubmitted={() => { setLeaveForm(null); loadDoctorWidgets({ silent: true }) }} />
            </Modal>
          )}


          {/* 3. Shift swaps — only when one is actually waiting on an answer */}
          {incomingSwaps.length > 0 && (
            <section>
              <SectionHeading>Swap requests for you</SectionHeading>
              <div className="space-y-3">
                {incomingSwaps.map(sw => (
                  <div key={sw.id} className="card p-4">
                    <p className="text-sm font-semibold text-ink">
                      {fullName(sw.requester) || 'A colleague'} wants to swap with you
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <SwapShift label="Their shift" entry={sw.requester_entry} />
                      <ArrowLeftRight className="h-4 w-4 flex-shrink-0 text-ink-muted" aria-hidden="true" />
                      <SwapShift label="Your shift" entry={sw.target_entry} />
                    </div>
                    <div className="mt-4 flex gap-2">
                      <button type="button" className="btn-success text-sm" onClick={() => respondToSwap(sw.id, 'accepted')}>
                        Accept
                      </button>
                      <button type="button" className="btn-danger-outline text-sm" onClick={() => respondToSwap(sw.id, 'rejected')}>
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {swapError && <p className="mt-2 text-sm text-flagRed">{swapError}</p>}
            </section>
          )}

          {/* 4. Birthdays — renders nothing at all when the window is empty */}
          <UpcomingBirthdays />
        </div>
      )}

      {!loading && isClerk && (
        <div className="mt-6 space-y-4">
          <div className="flex flex-wrap gap-2">
            <Link to="/roster" className="btn-secondary text-sm">Roster</Link>
            <Link to="/staff" className="btn-secondary text-sm">Staff</Link>
          </div>

          <div className="card p-6">
            <h2 className="text-sm font-semibold text-ink">Currently on shift</h2>
            {onShiftNow.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">Nobody currently rostered on.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm text-ink-light">
                {onShiftNow.map(e => (
                  <li key={`${e.date}-${e.profile_id}-${e.shift_type?.code}`}>
                    {e.profile?.name} {e.profile?.surname} — {e.shift_type?.label}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card p-6">
            <h2 className="text-sm font-semibold text-ink">Working in the next 24 hours</h2>
            {startingSoon.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">Nothing else coming up.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm text-ink-light">
                {startingSoon.map(e => (
                  <li key={`${e.date}-${e.profile_id}-${e.shift_type?.code}`}>
                    {e.profile?.name} {e.profile?.surname} — {e.shift_type?.label} ({e.date})
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card p-6">
            <h2 className="text-sm font-semibold text-ink">On leave now</h2>
            {onLeaveNow.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">Nobody currently on approved leave.</p>
            ) : (
              <div className="mt-3 space-y-4">
                {onLeaveNow.map(lr => (
                  <div key={lr.id}>
                    <p className="mb-1 text-xs font-medium text-ink-muted">{lr.profiles?.name} {lr.profiles?.surname}</p>
                    <LeaveDateRange dateFrom={lr.date_from} dateTo={lr.date_to} compact />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Last in the stack, as in every other role's view. */}
          <UpcomingBirthdays />
        </div>
      )}

      {!loading && isAdmin && (
        <div className="mt-6 space-y-6">
          {/* The two things an admin starts from here, above the first
              heading: side by side, full width on a phone, right-aligned
              from md. */}
          <QuickActions>
            <button type="button" onClick={() => setLeaveForm('capture')} className="btn-secondary min-h-[44px] justify-center whitespace-nowrap text-sm md:min-h-0">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Capture leave
            </button>
            <button type="button" onClick={() => setLateOpen(true)} className="btn-secondary min-h-[44px] justify-center whitespace-nowrap text-sm md:min-h-0">
              <AlarmClock className="h-4 w-4" aria-hidden="true" />
              Log late arrival
            </button>
          </QuickActions>
          {/* Same shape as the doctor view: a heading on the page ground
              with its link out on the right, and a card underneath. The
              headings stay put when a section is empty — the empty message
              goes inside the card.

              Needs attention — counts that are someone's job today, each row
              a link to where that job gets done. Rows with a count of zero
              aren't work, so they don't render. */}
          <section>
            {/* No link on this heading: the rows go to different places
                (requests, hours), and each row is already its own link. A
                single "View requests" beside an hours row pointed at the
                wrong page. */}
            <SectionHeading>Needs attention</SectionHeading>
            {lateOpen && <LateArrivalModal onClose={() => setLateOpen(false)} />}
            {leaveForm === 'capture' && (
              <Modal title="Capture leave for a doctor" onClose={() => setLeaveForm(null)}>
                <LeaveRequestForm onCancel={() => setLeaveForm(null)} captureOnly initialLeaveType="sick" onSubmitted={() => { loadAdminWidgets({ silent: true }) }} />
              </Modal>
            )}
            {pendingLeaveCount === 0 && attentionItems.length === 0 ? (
              <p className="card p-4 text-sm text-ink-muted">Nothing needs your attention</p>
            ) : (
              <div className="card divide-y divide-slate-line">
                {pendingLeaveCount > 0 && (
                  <AttentionRow
                    to={LEAVE_REQUESTS_PATH}
                    count={pendingLeaveCount}
                    label={`leave request${pendingLeaveCount === 1 ? '' : 's'} awaiting approval`}
                  />
                )}
                {attentionItems.map(item => (
                  <AttentionRow key={item.key} to={item.to} count={item.count} label={item.label} />
                ))}
              </div>
            )}
          </section>

          {/* Who is on now, by shift, and who starts next. */}
          <OnShiftPanel />

          {/* Team leave — read-only awareness: who is away today, and who
              starts leave soon. Stacked rows, like On shift above. */}
          <section>
            <SectionHeading to={TEAM_LEAVE_PATH} linkLabel="View team leave">Team leave</SectionHeading>
            <div className="card overflow-hidden">
              <PanelRows testId="team-leave-panel">
                <PanelRow label={<PanelLabel title="Away today" />} empty="Nobody away today">
                  {onLeaveNow.map(lr => <TeamLeaveRow key={lr.id} request={lr} />)}
                </PanelRow>
                <PanelRow label={<PanelLabel title={`Away in the next ${TEAM_LEAVE_LOOKAHEAD_DAYS} days`} />} empty="Nobody starting leave">
                  {onLeaveNext.map(lr => <TeamLeaveRow key={lr.id} request={lr} />)}
                </PanelRow>
              </PanelRows>
            </div>
          </section>

          {/* Sick leave — who is off sick today, and who has been in the
              last week. Kept apart from Team leave above, which is planned. */}
          <section>
            <SectionHeading to={TEAM_LEAVE_PATH} linkLabel="View team leave">Sick leave</SectionHeading>
            <div className="card overflow-hidden">
              <PanelRows testId="sick-leave-panel">
                <PanelRow label={<PanelLabel title="Off sick today" />} empty="Nobody off sick today">
                  {sickNow.map(lr => <TeamLeaveRow key={lr.id} request={lr} />)}
                </PanelRow>
                <PanelRow label={<PanelLabel title={`Off sick in the last ${SICK_LOOKBACK_DAYS} days`} />} empty="No other sick leave">
                  {sickRecent.map(lr => <TeamLeaveRow key={lr.id} request={lr} />)}
                </PanelRow>
              </PanelRows>
            </div>
          </section>

          <UpcomingBirthdays />
        </div>
      )}
    </div>
  )
}

// One person on the team-leave lists: their avatar, then who and when.
// The avatar is the same one the Staff list and Account pages show — on a
// list of five names, the face is what an admin recognises first, and the
// colour/pattern is how this app has always identified a doctor.
function TeamLeaveRow({ request }) {
  return (
    <li className="flex min-w-0 items-center gap-2.5">
      <ProfileAvatar profile={request.profiles} size={32} />
      <span className="min-w-0">
        <span className="block truncate whitespace-nowrap text-sm font-semibold text-ink">{fullName(request.profiles)}</span>
        <span className="block whitespace-nowrap text-xs text-ink-muted">
          {shortLeaveTypeLabel(request.leave_type)} · {formatShortDateRange(request.date_from, request.date_to)}
        </span>
      </span>
    </li>
  )
}

// One side of a swap — the shift chip plus whose it is. Uses the same
// DateCard as the shifts section above (times on a coloured footer, night
// shifts read off is_night_shift), so a shift looks like a shift wherever
// it appears on this page.
function SwapShift({ label, entry }) {
  if (!entry) return <p className="text-sm text-ink-muted">{label}: unavailable</p>
  return (
    <div>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{label}</p>
      <DateCard
        date={entry.date}
        startTime={entry.shift_type?.start_time}
        endTime={entry.shift_type?.end_time}
        night={entry.shift_type?.is_night_shift === true}
      />
    </div>
  )
}
