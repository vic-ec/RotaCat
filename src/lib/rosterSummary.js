// Live query layer for the Roster Summary tab — computed on demand from
// source tables (roster_entries/shift_types/leave_requests),
// never from the unpopulated monthly_stats table. See Section 12 of
// vhw_scheduling_rules_v2.md for the physical sheet this replicates.
import { supabase } from './supabase'
import { monthBounds, datesInRange } from './dateRange'
import { fetchApprovedLeaveByProfile } from './approvedLeave'
import { isEntryOnLeave } from './rosterVacancy'
import { entryDurationHours } from './shiftTimes'
import { fetchLieuBalances } from './myYearData'
import { leaveDaysByMonth } from './myYear'
import { fetchMonthMinimums, isUnderHoursTracked } from './contractMinimum'

// PH_* is the 3-slot weekend-style code set; PHW_* is the separate 4-slot
// set for a PH falling on a weekday (see CLAUDE.md's roster domain model) —
// both are broken out into their own shiftsByCode keys.
export const SUMMARY_SHIFT_CODES = [
  'WD_08', 'WD_12', 'WD_15', 'WD_22',
  'WE_08', 'WE_13', 'WE_20',
  'PHW_08', 'PHW_12', 'PHW_15', 'PHW_22',
  'PH_08', 'PH_13', 'PH_20',
]

export function emptyRow(profile) {
  return {
    profileId: profile.id,
    name: profile.name,
    surname: profile.surname,
    category: profile.category,
    contractType: profile.contract_type,
    minHours: profile.min_hours,
    // This month's minimum (lib/contractMinimum.js): lowered for leave,
    // for days not in the EC, and by the engine's variance.
    adjustedMinHours: profile.min_hours,
    minimumDetail: null,
    maxHours: profile.max_hours,
    colorCode: profile.color_code,
    totalHours: 0,
    locumHours: 0,
    shiftsByCode: Object.fromEntries(SUMMARY_SHIFT_CODES.map(c => [c, 0])),
    totalWeekdayNights: 0,
    totalWeekendNights: 0,
    totalNights: 0,
    totalPH: 0,
    leaveDays: 0,
    leaveByType: {},
    // Leave that was booked for this month and then cancelled — same
    // per-type day counts as leaveByType, kept apart so it never inflates
    // the live figures.
    cancelledLeaveByType: {},
    phLieuOwed: 0,
    phLieuTaken: 0,
  }
}

// Single per-doctor summary row for a given month, computed live from
// source tables (no caching, no scheduled recompute — see RosterSummaryPage
// for the refetch cadence). Excludes role='locum' profiles entirely; a
// locum-tagged shift covering a normally-contracted doctor
// (roster_entries.counts_toward_contract_hours=false on a row
// that still has a real profile_id) lands as locumHours on THEIR row
// instead of a separate locum row. Also excludes Consultant-category
// profiles — they get their own roster/planner/summary in a future phase,
// and aren't tracked via roster_entries.profile_id today anyway (the grid's
// Consultant column stores consultant_profile_id instead).
export async function fetchRosterSummary({ month, year }) {
  const { start: monthStart, end: monthEnd } = monthBounds(year, month)

  const [profilesRes, rosterMonthsRes, leaveRes, lieuBalances] = await Promise.all([
    supabase.from('profiles')
      .select('id, name, surname, category, contract_type, min_hours, max_hours, color_code, ec_start_date, scheduled_inactive_date')
      .eq('role', 'doctor').eq('is_approved', true).eq('is_active', true).neq('category', 'Consultant')
      .order('surname'),
    supabase.from('roster_months').select('id').eq('year', year).eq('month', month).is('deleted_at', null),
    supabase.from('leave_requests')
      .select('profile_id, leave_type, date_from, date_to, annual_leave_days, status')
      .in('status', ['approved', 'cancelled'])
      .lte('date_from', monthEnd).gte('date_to', monthStart),
    fetchLieuBalances(),
  ])

  if (profilesRes.error) throw new Error(profilesRes.error.message)
  if (rosterMonthsRes.error) throw new Error(rosterMonthsRes.error.message)
  if (leaveRes.error) throw new Error(leaveRes.error.message)

  const rosterMonthIds = (rosterMonthsRes.data || []).map(r => r.id)
  const entriesRes = rosterMonthIds.length > 0
    ? await supabase.from('roster_entries')
        .select('profile_id, date, is_locum, counts_toward_contract_hours, extra_hours, start_time_override, end_time_override, shift_types(code, duration_hours, day_type, is_night_shift, counts_as_we_night)')
        .in('roster_month_id', rosterMonthIds)
        .not('profile_id', 'is', null)
    : { data: [], error: null }
  if (entriesRes.error) throw new Error(entriesRes.error.message)

  const rows = (profilesRes.data || []).map(emptyRow)

  // A shift a doctor still holds but was on approved leave for is not a
  // shift they worked: it adds no hours and no shift, night or PH count.
  const leaveByProfile = await fetchApprovedLeaveByProfile(monthStart, monthEnd)
  tallyRosterEntries(rows, entriesRes.data || [], leaveByProfile)
  tallyLeaveRows(rows, leaveRes.data || [], { year, month })

  const minimums = await fetchMonthMinimums({ profiles: profilesRes.data || [], year, month })
  const underTracked = isUnderHoursTracked(year, month)
  for (const row of rows) {
    // Before HOURS_TRACKED_FROM no one is judged under their hours.
    row.underTracked = underTracked
    const m = minimums.get(row.profileId)
    if (!m) continue
    row.adjustedMinHours = m.minimum
    row.minimumDetail = m
  }

  // Days in lieu: a running balance across all time, not month-scoped —
  // earned from public holiday shifts worked on published rosters, taken as
  // approved time off in lieu. The same helper the My year page uses (see
  // myYear.js), so the two screens cannot disagree. ph_lieu_ledger is no
  // longer read: nothing ever wrote to it.
  for (const row of rows) {
    const balance = lieuBalances[row.profileId]
    if (!balance) continue
    row.phLieuOwed = balance.owed
    row.phLieuTaken = balance.taken
  }

  return rows
}

// Hours and shifts per doctor row, from the month's roster rows. Pure, and
// the rule My year's shiftCounts (lib/myYear.js) applies too, so the two
// pages count the same shifts: the tests hold them to it.
export function tallyRosterEntries(rows, entries, leaveByProfile) {
  const rowByProfileId = Object.fromEntries(rows.map(r => [r.profileId, r]))
  for (const entry of entries || []) {
    const row = rowByProfileId[entry.profile_id]
    const st = entry.shift_types
    if (!row || !st) continue
    if (isEntryOnLeave(entry, leaveByProfile)) continue
    // An adjusted shift counts its own length; it stays its shift type for
    // the night and PH counts below.
    const hours = entryDurationHours(entry, st) + Number(entry.extra_hours || 0)

    if (!entry.counts_toward_contract_hours) {
      row.locumHours += hours
      continue
    }
    row.totalHours += hours
    if (st.code in row.shiftsByCode) row.shiftsByCode[st.code]++
    if (st.is_night_shift) {
      row.totalNights++
      if (st.counts_as_we_night) row.totalWeekendNights++
      else row.totalWeekdayNights++
    }
    if (st.day_type === 'PH' || st.day_type === 'PH_weekday') row.totalPH++
  }
  return rows
}

// Leave days per doctor row for one month. Annual leave counts what it
// costs (annual_leave_days, shared over the months the way My year shares
// it, so the two pages and the twelve months always agree); every other
// type its calendar days.
export function tallyLeaveRows(rows, leaveRows, { year, month }) {
  const { start: monthStart, end: monthEnd } = monthBounds(year, month)
  const rowByProfileId = Object.fromEntries(rows.map(r => [r.profileId, r]))
  for (const lr of leaveRows || []) {
    const row = rowByProfileId[lr.profile_id]
    if (!row) continue
    const from = lr.date_from < monthStart ? monthStart : lr.date_from
    const to = lr.date_to > monthEnd ? monthEnd : lr.date_to
    if (from > to) continue
    const calendarDays = datesInRange(from, to).length
    const typeDays = lr.leave_type === 'annual'
      ? leaveDaysByMonth(lr, year)[month - 1]
      : calendarDays
    if (lr.status === 'cancelled') {
      row.cancelledLeaveByType[lr.leave_type] = (row.cancelledLeaveByType[lr.leave_type] || 0) + typeDays
      continue
    }
    // `leaveDays` stays calendar days — how long the doctor is away.
    row.leaveDays += calendarDays
    row.leaveByType[lr.leave_type] = (row.leaveByType[lr.leave_type] || 0) + typeDays
  }
  return rows
}

// Under is measured against the month's minimum — the one the
// roster engine aims for (see lib/contractMinimum.js).
export function hoursBand(row) {
  if (row.underTracked !== false && row.totalHours < (row.adjustedMinHours ?? row.minHours)) return 'under'
  if (row.maxHours != null && row.totalHours > row.maxHours) return 'over'
  return null
}

// Hours warnings for each roster on the Rosters list: { over, under }
// doctor counts, from the same summary and bands as Hours Summary.
// Rosters with neither are left out of the map.
export async function fetchHoursFlags(rosters) {
  const flags = new Map()
  await Promise.all(rosters.map(async r => {
    try {
      const rows = await fetchRosterSummary({ month: r.month, year: r.year })
      let over = 0
      let under = 0
      for (const row of rows) {
        const band = hoursBand(row)
        if (band === 'over') over++
        else if (band === 'under') under++
      }
      if (over || under) flags.set(r.id, { over, under })
    } catch { /* a roster whose summary can't be read just shows no flag */ }
  }))
  return flags
}
