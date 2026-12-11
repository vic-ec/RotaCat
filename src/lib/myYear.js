// Every figure on the "My year" page, All Leave's By month view and Hours
// Summary's days-in-lieu columns — worked out here, from rows the caller
// has already read (leave_requests, roster_entries, public_holidays).
// Pure: no Supabase, no clock (callers pass `today`). Components format
// what these return; they do not calculate.
import { addDays, datesInRange, monthBounds, parseLocalDate, dayOfWeek } from './dateRange'
import { annualDaysInRange } from './leaveDashboard'
import { leaveTypeGroupKey } from './leaveMatrix'
import { timeRangeLabel } from './shiftTimes'
import { shiftTimeRange } from './shiftLabels'

// Stored as a leave type, but a weekend-off arrangement rather than leave:
// never counted in a total, a month cell or the leave record (All Leave's
// By leave type table leaves it out the same way).
export const NOT_LEAVE_TYPES = new Set(['weekend_exception'])

// Which leave types count as a break, and how long one has to be.
export const BREAK_LEAVE_TYPES = ['annual']
export const BREAK_MIN_DAYS = 5

export const LIEU_LEAVE_TYPE = 'time_off_in_lieu'

export const MY_YEAR_SETTING_KEYS = ['attendance_visible_to_staff', 'my_year_long_break_days', 'lieu_count_night_before_ph']
export const DEFAULT_LONG_BREAK_DAYS = 120

// app_settings rows -> the three values these pages read, with the
// migration's defaults for a row that is missing (a cached shell ahead of
// the migration, or offline).
export function readMyYearSettings(rows) {
  const byKey = Object.fromEntries((rows || []).map(r => [r.key, r.value]))
  const days = Number(byKey.my_year_long_break_days)
  return {
    attendanceVisibleToStaff: (byKey.attendance_visible_to_staff ?? 'true') === 'true',
    longBreakDays: Number.isFinite(days) && days > 0 ? days : DEFAULT_LONG_BREAK_DAYS,
    lieuCountNightBefore: byKey.lieu_count_night_before_ph === 'true',
  }
}

// '08:00:00' -> '08h00'
export function shiftStartLabel(time) {
  const [h, m] = String(time || '').split(':')
  return h && m ? `${h}h${m}` : ''
}

export function daysBetween(fromStr, toStr) {
  return Math.round((parseLocalDate(toStr) - parseLocalDate(fromStr)) / 86400000)
}

const yearStart = year => `${year}-01-01`
const yearEnd = year => `${year}-12-31`
const touches = (r, from, to) => r.date_from <= to && r.date_to >= from
const clipDays = (r, from, to) => {
  const a = r.date_from < from ? from : r.date_from
  const b = r.date_to > to ? to : r.date_to
  return a <= b ? datesInRange(a, b).length : 0
}

// ── Leave days ─────────────────────────────────────────────────────────

// annual | sick | other — the three figures every summary splits leave into.
export function leaveBucket(leaveType) {
  if (leaveType === 'annual') return 'annual'
  if (leaveType === 'sick') return 'sick'
  return 'other'
}

// Approved leave that counts. Pending, rejected and cancelled never do.
export function isCountedLeave(request) {
  return request.status === 'approved' && !NOT_LEAVE_TYPES.has(request.leave_type)
}

// Days one request costs inside [from, to] — the rule Hours Summary uses:
// annual leave counts annual_leave_days (a proportional share when only
// part of the request is inside the range); every other type counts
// calendar days.
export function leaveDaysInRange(request, from, to) {
  if (request.leave_type === 'annual') return annualDaysInRange([request], from, to)
  return clipDays(request, from, to)
}

// The same figure split over the twelve months of `year`, so the months
// always add up to the year. Annual leave across a month end is shared in
// proportion to the calendar days in each month, whole days only, with the
// odd day going to the month holding the larger part.
export function leaveDaysByMonth(request, year) {
  const calendar = Array.from({ length: 12 }, (_, i) => {
    const { start, end } = monthBounds(year, i + 1)
    return clipDays(request, start, end)
  })
  if (request.leave_type !== 'annual') return calendar

  const total = leaveDaysInRange(request, yearStart(year), yearEnd(year))
  const weight = calendar.reduce((s, d) => s + d, 0)
  if (weight === 0) return calendar
  const exact = calendar.map(d => total * d / weight)
  const months = exact.map(Math.floor)
  let left = total - months.reduce((s, d) => s + d, 0)
  const order = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i)
  for (const { i } of order) {
    if (left <= 0) break
    if (calendar[i] === 0) continue
    months[i] += 1
    left -= 1
  }
  return months
}

// One person's year by month: days per month (all leave types together),
// the leave behind each month, and the annual / sick / other split.
// Invariant: the twelve months add up to `total`, and
// total = annual + sick + other.
export function buildMonthRow(requests, year) {
  const months = Array(12).fill(0)
  const entries = Array.from({ length: 12 }, () => [])
  const split = { annual: 0, sick: 0, other: 0 }
  for (const r of requests || []) {
    if (!isCountedLeave(r) || !touches(r, yearStart(year), yearEnd(year))) continue
    const bucket = leaveBucket(r.leave_type)
    leaveDaysByMonth(r, year).forEach((days, i) => {
      const { start, end } = monthBounds(year, i + 1)
      if (!touches(r, start, end)) return
      months[i] += days
      split[bucket] += days
      entries[i].push({ request: r, days, bucket })
    })
  }
  for (const list of entries) list.sort((a, b) => a.request.date_from.localeCompare(b.request.date_from))
  return { months, entries, ...split, total: split.annual + split.sick + split.other }
}

// The totals card. `today` splits booked annual leave into taken and
// upcoming; `allowance` is the annual entitlement in days.
export function leaveTotals(requests, year, today, allowance) {
  const ys = yearStart(year)
  const ye = yearEnd(year)
  const rows = (requests || []).filter(r => !NOT_LEAVE_TYPES.has(r.leave_type))
  const approved = rows.filter(r => r.status === 'approved')
  const annual = approved.filter(r => r.leave_type === 'annual')
  const booked = annual.reduce((s, r) => s + leaveDaysInRange(r, ys, ye), 0)

  const yesterday = addDays(today, -1)
  const takenTo = yesterday > ye ? ye : yesterday
  const taken = takenTo < ys ? 0 : Math.min(booked, annual.reduce((s, r) => s + leaveDaysInRange(r, ys, takenTo), 0))

  const sick = approved.filter(r => r.leave_type === 'sick' && touches(r, ys, ye))
  return {
    allowance,
    daysLeft: allowance - booked,
    daysBooked: booked,
    daysTaken: taken,
    daysUpcoming: booked - taken,
    // Pending is a queue, not a year total: every request still waiting
    // that touches the year shown or hasn't ended yet, whatever its year
    // (a request for next January shows in December). `pendingElsewhere`
    // is the part outside the year shown, for the line under the number.
    ...(() => {
      const pending = rows.filter(r => r.status === 'pending' && (touches(r, ys, ye) || r.date_to >= today))
        .sort((a, b) => a.date_from.localeCompare(b.date_from))
      return { pendingRequests: pending.length, pendingElsewhere: pending.filter(r => !touches(r, ys, ye)) }
    })(),
    sickDays: sick.reduce((s, r) => s + clipDays(r, ys, ye), 0),
    sickRequests: sick.length,
  }
}

// ── Breaks ─────────────────────────────────────────────────────────────

// Approved break-type leave, merged where requests touch or overlap, kept
// when the merged run covers BREAK_MIN_DAYS or more calendar days.
export function breakRanges(requests, types = BREAK_LEAVE_TYPES, minDays = BREAK_MIN_DAYS) {
  const rows = (requests || [])
    .filter(r => r.status === 'approved' && types.includes(r.leave_type))
    .map(r => ({ from: r.date_from, to: r.date_to }))
    .sort((a, b) => a.from.localeCompare(b.from))
  const merged = []
  for (const r of rows) {
    const last = merged[merged.length - 1]
    if (last && r.from <= addDays(last.to, 1)) {
      if (r.to > last.to) last.to = r.to
    } else {
      merged.push({ ...r })
    }
  }
  return merged
    .map(r => ({ ...r, days: datesInRange(r.from, r.to).length }))
    .filter(r => r.days >= minDays)
}

// last:    the most recent break begun on or before the reference day
//          (today, or 31 December when looking at a past year), with the
//          days since it ended. Looks back before the displayed year.
// next:    the first break booked after today.
// longestStretch: the longest run of days without a break inside the
//          displayed year, up to today.
// `last` null with `noneThisYear` true means no break at all on record:
// "None since joining".
export function breakSummary(requests, year, today, { startDate = null } = {}) {
  const ranges = breakRanges(requests)
  const ys = yearStart(year)
  const ye = yearEnd(year)
  const ref = today > ye ? ye : today

  const before = ranges.filter(r => r.from <= ref)
  const lastRange = before[before.length - 1] || null
  const last = lastRange && {
    ...lastRange,
    ongoing: lastRange.to >= ref,
    daysAgo: Math.max(0, daysBetween(lastRange.to, ref)),
  }

  const nextRange = ranges.find(r => r.from > today) || null
  const next = nextRange && { ...nextRange, daysAway: daysBetween(today, nextRange.from) }

  const windowFrom = startDate && startDate > ys ? startDate : ys
  const windowTo = ref
  let longestStretch = 0
  if (windowFrom <= windowTo && windowTo >= ys) {
    let cursor = windowFrom
    for (const r of ranges) {
      if (r.to < windowFrom || r.from > windowTo) continue
      if (r.from > cursor) longestStretch = Math.max(longestStretch, daysBetween(cursor, r.from))
      const after = addDays(r.to, 1)
      if (after > cursor) cursor = after
    }
    if (cursor <= windowTo) longestStretch = Math.max(longestStretch, daysBetween(cursor, windowTo) + 1)
  }

  return {
    last,
    next,
    longestStretch,
    breakThisYear: Boolean(last && last.to >= ys),
    noneSinceJoining: !last,
  }
}

// ── Days in lieu ───────────────────────────────────────────────────────

// [[from, to]] for every approved request — a shift held over approved
// leave was not worked (the rule Hours Summary applies to hours).
export function approvedLeaveRanges(requests) {
  return (requests || []).filter(r => r.status === 'approved').map(r => [r.date_from, r.date_to])
}

function onLeave(date, ranges) {
  return (ranges || []).some(([from, to]) => date >= from && date <= to)
}

const entryDate = e => (e.date || '').slice(0, 10)

// One row per public holiday shift this person worked: 1 day in lieu each.
//   entries   roster rows from published or archived rosters only
//   holidays  Map of 'YYYY-MM-DD' -> holiday name
// Not earned: a struck-through (vacated) doctor — the row no longer carries
// their profile_id; a locum shift (is_locum), even when a permanent doctor
// works it; a shift held over approved leave. With `countNightBefore`, a
// night shift dated the day before a public holiday earns one too.
export function lieuEarnedRows(entries, holidays, { profileId, leaveRanges = [], countNightBefore = false } = {}) {
  const rows = []
  for (const e of entries || []) {
    if (!e.profile_id || e.profile_id !== profileId || e.is_locum) continue
    const date = entryDate(e)
    if (onLeave(date, leaveRanges)) continue
    const base = { entryId: e.id, rosterMonthId: e.roster_month_id, date, shiftCode: e.shift_types?.code ?? null, shiftType: e.shift_types ?? null }
    if (holidays.has(date)) {
      rows.push({ ...base, holidayDate: date, holidayName: holidays.get(date), nightBefore: false })
    } else if (countNightBefore && e.shift_types?.is_night_shift && holidays.has(addDays(date, 1))) {
      const next = addDays(date, 1)
      rows.push({ ...base, holidayDate: next, holidayName: holidays.get(next), nightBefore: true })
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date))
}

// Approved time off in lieu, in calendar days.
export function lieuTakenDays(requests, from = '0000-01-01', to = '9999-12-31') {
  return (requests || [])
    .filter(r => r.status === 'approved' && r.leave_type === LIEU_LEAVE_TYPE)
    .reduce((s, r) => s + clipDays(r, from, to), 0)
}

// The running balance, across all time: owed = earned - taken, never below 0.
export function lieuBalance(entries, holidays, requests, { profileId, countNightBefore = false } = {}) {
  const rows = lieuEarnedRows(entries, holidays, { profileId, leaveRanges: approvedLeaveRanges(requests), countNightBefore })
  const taken = lieuTakenDays(requests)
  return { rows, earned: rows.length, taken, owed: Math.max(0, rows.length - taken) }
}

// The same balance for everyone at once (Hours Summary): { [profileId]:
// { earned, taken, owed } }. `requests` is every approved request for the
// people in `entries`.
export function lieuBalancesByProfile(entries, holidays, requests, { countNightBefore = false } = {}) {
  const entriesBy = new Map()
  for (const e of entries || []) {
    if (!e.profile_id) continue
    if (!entriesBy.has(e.profile_id)) entriesBy.set(e.profile_id, [])
    entriesBy.get(e.profile_id).push(e)
  }
  const requestsBy = new Map()
  for (const r of requests || []) {
    if (!requestsBy.has(r.profile_id)) requestsBy.set(r.profile_id, [])
    requestsBy.get(r.profile_id).push(r)
  }
  const out = {}
  for (const profileId of new Set([...entriesBy.keys(), ...requestsBy.keys()])) {
    const { earned, taken, owed } = lieuBalance(entriesBy.get(profileId) || [], holidays, requestsBy.get(profileId) || [], { profileId, countNightBefore })
    out[profileId] = { earned, taken, owed }
  }
  return out
}

// ── Shifts worked ──────────────────────────────────────────────────────

// The four day types, in Hours Summary's order and with its split: every
// shift sits in exactly one, by the shift type's own day_type (never its
// code), with its night inside it, as Hours Summary's Weekday, Weekend,
// PH (Weekday) and PH (Weekend) columns have it. So My year and Hours
// Summary count and show the same thing, line for line.
export const SHIFT_DAY_GROUPS = [
  { key: 'weekday', label: 'Weekdays', nightLabel: 'Weekdays' },
  { key: 'weekend', label: 'Weekends', nightLabel: 'Weekends' },
  { key: 'PH_weekday', label: 'Public holiday on a weekday', nightLabel: 'Public holiday on a weekday' },
  { key: 'PH', label: 'Public holiday on a weekend', nightLabel: 'Public holiday on a weekend' },
]
const GROUP_KEYS = new Set(SHIFT_DAY_GROUPS.map(g => g.key))

// One line of the breakdown: a day type and a start, from the shift type's
// fields ('weekday:08', 'weekend:20n'). Null when the type fits no group,
// which the tests treat as a failure rather than a silent drop.
export function shiftLineOf(shiftType) {
  if (!shiftType || !GROUP_KEYS.has(shiftType.day_type)) return null
  const start = String(shiftType.start_time || '').slice(0, 2)
  if (!/^\d\d$/.test(start)) return null
  const night = Boolean(shiftType.is_night_shift)
  return { key: `${shiftType.day_type}:${start}${night ? 'n' : ''}`, group: shiftType.day_type, start, night, label: shiftRangeOf(shiftType, start), kind: shiftKindOf(start, night) }
}

// "08h-18h", as Hours Summary heads its columns; for a type the frontend
// hasn't been taught, built from its own start and end.
function shiftRangeOf(shiftType, start) {
  const known = shiftTimeRange(shiftType.code)
  if (known && known !== shiftType.code) return known
  const end = String(shiftType.end_time || '').slice(0, 2)
  return /^\d\d$/.test(end) ? `${start}h-${end}h` : `${start}h`
}

// Day, Midday, Late or Night, from the start (the swap screen's bands).
export const SHIFT_KIND_LABELS = { day: 'Day', midday: 'Midday', late: 'Late', night: 'Night' }
function shiftKindOf(start, night) {
  const h = Number(start)
  if (night || h >= 19 || h < 6) return 'night'
  if (h >= 14) return 'late'
  return h >= 11 ? 'midday' : 'day'
}

// Every line the breakdown shows, by group: one per shift type in
// `shiftTypes` (the live table; inactive types only when someone worked
// one) and any other a roster row carries. Day shifts by start, the night
// last. `unplaced`: shift types that fit no line.
export function shiftLines(shiftTypes = [], entries = []) {
  const lines = new Map()
  const unplaced = []
  const add = st => {
    const line = shiftLineOf(st)
    if (!line) { if (st && !unplaced.some(u => u.code === st.code)) unplaced.push(st); return }
    if (!lines.has(line.key)) lines.set(line.key, line)
  }
  for (const st of shiftTypes || []) if (st.is_active !== false) add(st)
  for (const e of entries || []) if (e.shift_types) add(e.shift_types)
  const order = (a, b) => Number(a.night) - Number(b.night) || a.start.localeCompare(b.start)
  return {
    groups: SHIFT_DAY_GROUPS.map(g => ({ ...g, lines: [...lines.values()].filter(l => l.group === g.key).sort(order) })),
    unplaced,
  }
}

// Whether a roster row is a shift this person worked — Hours Summary's
// rule: theirs, with a shift type, counting toward contract hours (a
// locum-tagged shift is locum hours, not a shift), and not held over their
// approved leave (unless they worked it as a locum).
export function isWorkedShift(entry, { profileId, leaveRanges = [] } = {}) {
  if (!entry || entry.profile_id !== profileId || !entry.shift_types) return false
  if (entry.counts_toward_contract_hours === false || entry.counts_toward_contract_hours === null) return false
  return entry.is_locum || !onLeave(entryDate(entry), leaveRanges)
}

const emptyTally = () => ({ byLine: {}, total: 0, nights: 0 })

// Shifts this person worked in `year`: per line, the total and the nights,
// for each month and for the year. Every month's lines add up to its total,
// and the twelve months to the year's.
export function shiftCounts(entries, { profileId, year, leaveRanges = [] } = {}) {
  const months = Array.from({ length: 12 }, emptyTally)
  const all = emptyTally()
  for (const e of entries || []) {
    const date = entryDate(e)
    if (date < yearStart(year) || date > yearEnd(year)) continue
    if (!isWorkedShift(e, { profileId, leaveRanges })) continue
    const line = shiftLineOf(e.shift_types)
    if (!line) continue
    for (const t of [months[Number(date.slice(5, 7)) - 1], all]) {
      t.byLine[line.key] = (t.byLine[line.key] || 0) + 1
      t.total += 1
      if (line.night) t.nights += 1
    }
  }
  return { counts: all.byLine, total: all.total, nights: all.nights, months }
}

// Leave days per month and type, by the same rule as the totals (annual
// leave its charged days, shared over the months; every other type its
// calendar days). `leave` is every type but sick; `sick` is sick.
export function leaveCounts(requests, year) {
  const months = Array.from({ length: 12 }, () => ({ byType: {}, leave: 0, sick: 0 }))
  for (const r of requests || []) {
    if (!isCountedLeave(r) || !touches(r, yearStart(year), yearEnd(year))) continue
    leaveDaysByMonth(r, year).forEach((days, i) => {
      if (!days) return
      const m = months[i]
      m.byType[r.leave_type] = (m.byType[r.leave_type] || 0) + days
      if (r.leave_type === 'sick') m.sick += days
      else m.leave += days
    })
  }
  return months
}

// "6 shifts · 1 night · 0 leave · 0 sick" for a month's { shifts, nights,
// leave, sick }; with `always: false` the leave and sick only when either
// is above zero.
export function monthTotalsLine(t, { always = true } = {}) {
  if (!t) return ''
  const n = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
  const parts = [n(t.shifts, 'shift'), n(t.nights, 'night')]
  if (always || t.leave || t.sick) parts.push(`${t.leave} leave`, `${t.sick} sick`)
  return parts.join(' · ')
}

// A breakdown, ready to print: groups of { key, label, count } lines, each
// with its total, and the whole total. `tab`: 'shifts' (the four day
// types, each with its night), 'nights' (one group, a line per day type's
// night) or 'leave' (one group, a line per leave type; annual and sick
// always). `lines` from shiftLines; `tally` one month's (or the year's)
// { byLine } from shiftCounts; `leave` one month's leaveCounts.
export function breakdownGroups(tab, { lines, tally, leave, leaveTypes = [] } = {}) {
  if (tab === 'leave') {
    const types = ['annual', 'sick', ...leaveTypes.filter(t => t !== 'annual' && t !== 'sick' && leave?.byType[t])]
    for (const t of Object.keys(leave?.byType || {})) if (!types.includes(t)) types.push(t)
    const rows = types.map(t => ({ key: t, leaveType: t, count: leave?.byType[t] || 0 }))
    const total = rows.reduce((s, r) => s + r.count, 0)
    return { groups: [{ key: 'leave', label: 'Leave by type', total, lines: rows }], total }
  }
  const count = l => tally?.byLine[l.key] || 0
  if (tab === 'nights') {
    const rows = lines.groups.flatMap(g => g.lines.filter(l => l.night).map(l => ({ key: l.key, label: `${g.nightLabel} · ${l.label}`, start: l.start, kind: l.kind, count: count(l) })))
    const total = rows.reduce((s, r) => s + r.count, 0)
    return { groups: [{ key: 'nights', label: 'Nights', total, lines: rows }], total }
  }
  const groups = lines.groups.map(g => {
    const rows = g.lines.map(l => ({ key: l.key, label: l.label, start: l.start, kind: l.kind, count: count(l) }))
    return { key: g.key, label: g.label, total: rows.reduce((s, r) => s + r.count, 0), lines: rows }
  })
  return { groups, total: groups.reduce((s, g) => s + g.total, 0) }
}

// Days a consultant appears on the roster. Consultant rostering proper is a
// later phase; until then these days read "On call".
export function onCallDates(entries, profileId, year) {
  const dates = new Set()
  for (const e of entries || []) {
    const date = entryDate(e)
    if (e.consultant_profile_id === profileId && date >= yearStart(year) && date <= yearEnd(year)) dates.add(date)
  }
  return [...dates].sort()
}

// ── Leave record ───────────────────────────────────────────────────────

// Every request touching the year (any status), newest first.
// Which years a leave request belongs to in a year-by-year list of
// requests (All Requests, My year's Leave tab): every year its dates touch,
// and also the year it was made, decided (approved or rejected) or
// cancelled in. A December decision about January leave then shows in both
// years: the year it was dealt with, and the year it applies to.
const yearOfTimestamp = ts => (ts ? new Date(ts).getFullYear() : null)
export function requestInYear(request, year) {
  if (touches(request, yearStart(year), yearEnd(year))) return true
  return [request.created_at, request.reviewed_at, request.cancelled_at].some(ts => yearOfTimestamp(ts) === year)
}

export function leaveRecord(requests, year) {
  return (requests || [])
    .filter(r => !NOT_LEAVE_TYPES.has(r.leave_type) && requestInYear(r, year))
    .sort((a, b) => b.date_from.localeCompare(a.date_from) || b.date_to.localeCompare(a.date_to))
}

// Who is on a shift this person came off, or still holds while on leave.
//   not_covered  nobody: still on it (struck through), or no cover wanted
//   open_locum   an open locum slot
//   locum        a named locum
//   colleague    another doctor
export function coverKind(entry, profileId) {
  if (entry.profile_id === profileId && !entry.vacated_profile_id) return 'not_covered'
  if (entry.profile_id) return entry.is_locum ? 'locum' : 'colleague'
  if (entry.is_locum) return String(entry.locum_name || '').trim() || entry.locum_contact_id ? 'locum' : 'open_locum'
  return 'not_covered'
}

export const COVER_TEXT = {
  not_covered: 'not covered',
  open_locum: 'open locum slot',
  locum: 'locum',
  colleague: 'covered by a colleague',
}

// The shifts a leave request took this person off, each with its cover.
//   entries          this person's roster rows (held or vacated)
//   publishedMonths  Set of 'YYYY-MM' with a published or archived roster
// kind: 'shifts' | 'off_roster' (rostered period, no shift on those days)
//     | 'not_rostered' (no published roster for those dates yet)
export function coverForRequest(request, entries, { profileId, publishedMonths = new Set(), today } = {}) {
  const shifts = []
  for (const e of entries || []) {
    const date = entryDate(e)
    const linked = e.vacated_leave_request_id === request.id
    const inRange = date >= request.date_from && date <= request.date_to
    const vacatedHere = e.vacated_profile_id === profileId && inRange && !e.vacated_leave_request_id
    const stillHolds = e.profile_id === profileId && !e.vacated_profile_id && inRange && request.status === 'approved'
    if (!linked && !vacatedHere && !stillHolds) continue
    shifts.push({
      entryId: e.id,
      rosterMonthId: e.roster_month_id,
      date,
      shiftCode: e.shift_types?.code ?? null,
      startLabel: shiftStartLabel(e.start_time_override || e.shift_types?.start_time),
      // "12h–22h"; '' on a cached row read before end times were fetched.
      timeRange: timeRangeLabel(e.start_time_override || e.shift_types?.start_time, e.end_time_override || e.shift_types?.end_time),
      cover: coverKind(e, profileId),
      coverProfileId: e.profile_id && e.profile_id !== profileId ? e.profile_id : null,
      locumName: e.is_locum ? (String(e.locum_name || '').trim() || null) : null,
    })
  }
  shifts.sort((a, b) => a.date.localeCompare(b.date))
  if (shifts.length > 0) return { kind: 'shifts', shifts }

  const months = new Set(datesInRange(request.date_from, request.date_to).map(d => d.slice(0, 7)))
  const rostered = [...months].some(m => publishedMonths.has(m))
  if (!rostered && today && request.date_to >= today) return { kind: 'not_rostered', shifts }
  return { kind: 'off_roster', shifts }
}

// "08h00 · not covered" / "2 shifts · 1 not covered" / "Off roster".
export function coverSummary(cover) {
  if (cover.kind === 'not_rostered') return 'Not yet rostered'
  if (cover.kind === 'off_roster') return 'Off roster'
  if (cover.shifts.length === 1) {
    const s = cover.shifts[0]
    return `${s.startLabel} · ${COVER_TEXT[s.cover]}`
  }
  const open = cover.shifts.filter(s => s.cover === 'not_covered' || s.cover === 'open_locum').length
  return `${cover.shifts.length} shifts · ${open === 0 ? 'all covered' : `${open} not covered`}`
}

// The Leave tab's two columns, from the same cover:
// shiftsAffected  "12h–22h" for one shift, "2 shifts affected" for more,
//                 "—" for none
// coverNote       "Covered" / "Not covered" / "1 of 2 not covered" /
//                 "Off roster" / "Not yet rostered"
export function shiftsAffected(cover) {
  if (!cover || cover.shifts.length === 0) return '—'
  if (cover.shifts.length === 1) return cover.shifts[0].timeRange || cover.shifts[0].startLabel
  return `${cover.shifts.length} shifts affected`
}

// One line per affected shift, for the Leave tab's list behind
// "3 shifts affected": { entryId, rosterMonthId, date, time, note }, where
// note is "Not covered", "Covered by {name}" or "Locum · {name}".
// `names` maps profile id -> full name.
export function affectedShiftLines(cover, names = {}) {
  return (cover?.shifts || []).map(s => ({
    entryId: s.entryId,
    rosterMonthId: s.rosterMonthId,
    date: s.date,
    time: s.timeRange || s.startLabel,
    note: s.cover === 'not_covered' || s.cover === 'open_locum'
      ? 'Not covered'
      : s.cover === 'locum'
        ? `Locum${s.locumName || names[s.coverProfileId] ? ` · ${String(s.locumName || names[s.coverProfileId]).replace(/^\[\s*|\s*\]$/g, '')}` : ''}`
        : `Covered${names[s.coverProfileId] ? ` by ${names[s.coverProfileId]}` : ''}`,
  }))
}

export function coverNote(cover) {
  if (!cover) return '—'
  if (cover.kind === 'not_rostered') return 'Not yet rostered'
  if (cover.kind === 'off_roster') return 'Off roster'
  const open = cover.shifts.filter(s => s.cover === 'not_covered' || s.cover === 'open_locum').length
  if (open === 0) return 'Covered'
  if (open === cover.shifts.length) return 'Not covered'
  return `${open} of ${cover.shifts.length} not covered`
}

// ── Year at a glance ───────────────────────────────────────────────────

// Every day of the year: { date, weekend, holidayName, leave, shift, onCall,
// late }. `leave` is the approved request covering the day (annual first
// when two overlap); `shift` the roster row this person holds or came off.
export function buildYearDays(year, { requests = [], holidays = new Map(), entries = [], profileId, lateDates = new Set() } = {}) {
  const counted = requests.filter(isCountedLeave)
    .sort((a, b) => (a.leave_type === 'annual' ? 0 : 1) - (b.leave_type === 'annual' ? 0 : 1))
  const shiftByDate = new Map()
  const onCall = new Set()
  for (const e of entries) {
    const date = entryDate(e)
    if (e.consultant_profile_id === profileId) onCall.add(date)
    if (e.profile_id === profileId || e.vacated_profile_id === profileId) {
      // A shift still held wins over one they came off the same day.
      if (!shiftByDate.has(date) || e.profile_id === profileId) shiftByDate.set(date, e)
    }
  }
  return datesInRange(yearStart(year), yearEnd(year)).map(date => {
    const dow = dayOfWeek(date)
    const leave = counted.find(r => date >= r.date_from && date <= r.date_to) || null
    return {
      date,
      weekend: dow === 0 || dow === 6,
      holidayName: holidays.get(date) || null,
      leave,
      leaveGroup: leave ? leaveTypeGroupKey(leave.leave_type) : null,
      shift: shiftByDate.get(date) || null,
      onCall: onCall.has(date),
      late: lateDates.has(date),
    }
  })
}

// What a day's cell in the month calendar shows, as one pill (or null for
// a day off): leave wins over a shift ({ kind: 'leave', text: 'AL',
// leaveType }); else the start of the shift this person holds on a
// published roster ({ kind: 'shift', text: '08h', code, adjusted }), the
// actual start with a * when its times were changed; else the consultant's
// on-call day ({ kind: 'oncall', text: 'OC' }).
export function dayPill(day, profileId, leaveCodeOf = t => t) {
  if (day.leave) return { kind: 'leave', text: leaveCodeOf(day.leave.leave_type), leaveType: day.leave.leave_type }
  const e = day.shift
  if (e && e.profile_id === profileId && e.shift_types) {
    const start = String(e.start_time_override || e.shift_types.start_time || '').slice(0, 2)
    if (start) {
      const adjusted = Boolean(e.start_time_override) && String(e.start_time_override).slice(0, 5) !== String(e.shift_types.start_time || '').slice(0, 5)
      return { kind: 'shift', text: `${start}h${adjusted ? '*' : ''}`, code: e.shift_types.code, adjusted }
    }
  }
  if (day.onCall) return { kind: 'oncall', text: 'OC' }
  return null
}

// The same days as week columns, rows Monday to Sunday; null pads the
// first and last week. Each column carries the month it starts, for the
// labels along the top.
export function yearWeekColumns(days) {
  const columns = []
  let column = null
  for (const day of days) {
    const row = (dayOfWeek(day.date) + 6) % 7 // Mon = 0
    if (!column || row === 0) {
      column = Array(7).fill(null)
      columns.push(column)
    }
    column[row] = day
  }
  return columns
}

export function daysByMonth(days) {
  const months = Array.from({ length: 12 }, () => [])
  for (const day of days) months[Number(day.date.slice(5, 7)) - 1].push(day)
  return months
}

// The month calendar's key: only what the month shows. Shifts by kind,
// morning to night, each with the starts worked that month ("08h Day",
// "12h 13h Midday", "15h Late", "22h 20h Night"); each leave type once (in
// order of first appearance); then on call, times changed and late
// arrivals when any day has them. `empty`: some day carries nothing.
const KEY_KINDS = [
  { kind: 'day', label: 'Day' },
  { kind: 'midday', label: 'Midday' },
  { kind: 'late', label: 'Late' },
  { kind: 'night', label: 'Night' },
]

function kindForStart(start, night) {
  const h = Number(start)
  if (night || h >= 20) return 'night'
  if (h >= 15) return 'late'
  if (h >= 12) return 'midday'
  return 'day'
}

export function monthKeyItems(monthDays, profileId, { showLate = false } = {}) {
  const starts = new Map()
  const leave = []
  let onCall = false
  let adjusted = false
  let empty = false
  let late = false
  for (const day of monthDays) {
    const pill = dayPill(day, profileId)
    if (showLate && day.late) late = true
    if (!pill) { empty = true; continue }
    if (pill.kind === 'leave') { if (!leave.includes(pill.leaveType)) leave.push(pill.leaveType); continue }
    if (pill.kind === 'oncall') { onCall = true; continue }
    if (pill.adjusted) { adjusted = true; continue }
    const start = pill.text.slice(0, 2)
    const st = day.shift.shift_types
    if (!starts.has(start)) starts.set(start, { start, code: st.code, kind: kindForStart(start, st.is_night_shift) })
  }
  // Night reads 22h before 20h (the weekday first, as the other kinds).
  const order = (a, b) => (a.kind === 'night' ? b.start.localeCompare(a.start) : a.start.localeCompare(b.start))
  const shifts = KEY_KINDS
    .map(k => ({ ...k, starts: [...starts.values()].filter(s => s.kind === k.kind).sort(order) }))
    .filter(k => k.starts.length)
  return { shifts, leave, onCall, adjusted, late, empty }
}
