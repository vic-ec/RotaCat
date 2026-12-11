import { describe, it, expect } from 'vitest'
import {
  monthKeyItems,
  readMyYearSettings, leaveBucket, leaveDaysByMonth, buildMonthRow, leaveTotals, breakRanges, breakSummary,
  lieuEarnedRows, lieuBalance, lieuBalancesByProfile, shiftLineOf, shiftLines, shiftCounts, leaveCounts, breakdownGroups, onCallDates, leaveRecord, requestInYear, dayPill,
  coverForRequest, coverSummary, shiftsAffected, coverNote, affectedShiftLines, buildYearDays, yearWeekColumns, daysByMonth,
} from './myYear'

let seq = 0
const leave = (leave_type, date_from, date_to, extra = {}) => ({
  id: `lr${++seq}`, profile_id: 'p1', leave_type, date_from, date_to, status: 'approved', annual_leave_days: null, ...extra,
})
const ST = {
  WD_08: { code: 'WD_08', day_type: 'weekday', is_night_shift: false, start_time: '08:00:00' },
  WD_12: { code: 'WD_12', day_type: 'weekday', is_night_shift: false, start_time: '12:00:00' },
  WD_15: { code: 'WD_15', day_type: 'weekday', is_night_shift: false, start_time: '15:00:00' },
  WD_22: { code: 'WD_22', day_type: 'weekday', is_night_shift: true, start_time: '22:00:00' },
  WE_08: { code: 'WE_08', day_type: 'weekend', is_night_shift: false, start_time: '08:00:00' },
  WE_20: { code: 'WE_20', day_type: 'weekend', is_night_shift: true, start_time: '20:00:00' },
  PH_08: { code: 'PH_08', day_type: 'PH', is_night_shift: false, start_time: '08:00:00' },
  PHW_22: { code: 'PHW_22', day_type: 'PH_weekday', is_night_shift: true, start_time: '22:00:00' },
}
const entry = (date, code, extra = {}) => ({
  id: `e${++seq}`, roster_month_id: `m-${date.slice(0, 7)}`, date, profile_id: 'p1', is_locum: false,
  counts_toward_contract_hours: true, shift_types: ST[code], ...extra,
})
const HOLIDAYS = new Map([['2026-12-16', 'Day of Reconciliation'], ['2026-12-25', 'Christmas Day']])

describe('readMyYearSettings', () => {
  it('falls back to the migration defaults when rows are missing', () => {
    expect(readMyYearSettings([])).toEqual({ attendanceVisibleToStaff: true, longBreakDays: 120, lieuCountNightBefore: false })
  })
  it('reads the stored values', () => {
    expect(readMyYearSettings([
      { key: 'attendance_visible_to_staff', value: 'false' },
      { key: 'my_year_long_break_days', value: '90' },
      { key: 'lieu_count_night_before_ph', value: 'true' },
    ])).toEqual({ attendanceVisibleToStaff: false, longBreakDays: 90, lieuCountNightBefore: true })
  })
})

describe('leave days', () => {
  it('buckets types into annual, sick and other', () => {
    expect(['annual', 'sick', 'study', 'time_off_in_lieu'].map(leaveBucket)).toEqual(['annual', 'sick', 'other', 'other'])
  })

  it('counts annual_leave_days for annual leave and calendar days for the rest', () => {
    const al = leave('annual', '2026-03-07', '2026-03-15', { annual_leave_days: 5 })
    const sk = leave('sick', '2026-03-20', '2026-03-22')
    expect(leaveDaysByMonth(al, 2026)[2]).toBe(5)
    expect(leaveDaysByMonth(sk, 2026)[2]).toBe(3)
  })

  it('shares annual leave across a month end so the months add up to the request', () => {
    // 10 calendar days, 7 leave days: 3 in June, 7 in July by calendar.
    const al = leave('annual', '2026-06-28', '2026-07-07', { annual_leave_days: 7 })
    const months = leaveDaysByMonth(al, 2026)
    expect(months[5] + months[6]).toBe(7)
    expect(months[5]).toBe(2)
    expect(months[6]).toBe(5)
  })

  it('only counts the part of a request inside the year', () => {
    const al = leave('annual', '2026-12-29', '2027-01-02', { annual_leave_days: 5 })
    expect(leaveDaysByMonth(al, 2026).reduce((s, d) => s + d, 0)).toBe(3)
    expect(leaveDaysByMonth(al, 2027).reduce((s, d) => s + d, 0)).toBe(2)
  })

  it('holds the invariant: months add up to the total, and the total is annual + sick + other', () => {
    const requests = [
      leave('annual', '2026-01-28', '2026-02-10', { annual_leave_days: 10 }),
      leave('annual', '2026-06-28', '2026-07-07', { annual_leave_days: 7 }),
      leave('annual', '2026-12-29', '2027-01-02', { annual_leave_days: 5 }),
      leave('sick', '2026-03-30', '2026-04-02'),
      leave('study', '2026-08-31', '2026-09-04'),
      leave('time_off_in_lieu', '2026-10-01', '2026-10-01'),
      leave('annual', '2026-05-01', '2026-05-05', { status: 'pending', annual_leave_days: 3 }),
      leave('sick', '2026-05-10', '2026-05-12', { status: 'cancelled' }),
      leave('weekend_exception', '2026-05-16', '2026-05-17'),
    ]
    const row = buildMonthRow(requests, 2026)
    expect(row.months.reduce((s, d) => s + d, 0)).toBe(row.total)
    expect(row.total).toBe(row.annual + row.sick + row.other)
    expect(row.annual).toBe(10 + 7 + 3)
    expect(row.sick).toBe(4)
    expect(row.other).toBe(6)
    // Pending, cancelled and weekend-off requests never reach a month.
    expect(row.months[4]).toBe(0)
    expect(row.entries[4]).toEqual([])
  })

  it('lists the leave behind each month', () => {
    const row = buildMonthRow([leave('sick', '2026-03-30', '2026-04-02')], 2026)
    expect(row.entries[2].map(e => e.days)).toEqual([2])
    expect(row.entries[3].map(e => e.days)).toEqual([2])
  })

  it('builds the totals card', () => {
    const requests = [
      leave('annual', '2026-02-02', '2026-02-06', { annual_leave_days: 5 }),
      leave('annual', '2026-12-14', '2026-12-18', { annual_leave_days: 5 }),
      leave('annual', '2026-12-28', '2026-12-30', { annual_leave_days: 3, status: 'pending' }),
      leave('sick', '2026-04-01', '2026-04-02'),
      leave('sick', '2026-09-09', '2026-09-09'),
      leave('weekend_exception', '2026-05-16', '2026-05-17', { status: 'pending' }),
    ]
    expect(leaveTotals(requests, 2026, '2026-11-24', 22)).toEqual({
      allowance: 22, daysLeft: 12, daysBooked: 10, daysTaken: 5, daysUpcoming: 5,
      pendingRequests: 1, pendingElsewhere: [], sickDays: 3, sickRequests: 2,
    })
  })
})

describe('breaks', () => {
  it('needs 5 or more consecutive calendar days, merging requests that touch', () => {
    const requests = [
      leave('annual', '2026-03-02', '2026-03-04'),
      leave('annual', '2026-03-05', '2026-03-06'),
      leave('annual', '2026-06-01', '2026-06-03'),
      leave('sick', '2026-08-01', '2026-08-20'),
    ]
    expect(breakRanges(requests)).toEqual([{ from: '2026-03-02', to: '2026-03-06', days: 5 }])
  })

  it('reports the last break, the longest stretch and the next booked break', () => {
    const requests = [
      leave('annual', '2026-03-02', '2026-03-08'),
      leave('annual', '2026-12-14', '2026-12-20'),
    ]
    const s = breakSummary(requests, 2026, '2026-11-24')
    expect(s.last).toMatchObject({ from: '2026-03-02', to: '2026-03-08', daysAgo: 261, ongoing: false })
    expect(s.next).toMatchObject({ from: '2026-12-14', daysAway: 20 })
    // 9 March to 24 November inclusive.
    expect(s.longestStretch).toBe(261)
    expect(s.breakThisYear).toBe(true)
    expect(s.noneSinceJoining).toBe(false)
  })

  it('looks back before the displayed year for the last break', () => {
    const s = breakSummary([leave('annual', '2025-10-06', '2025-10-12')], 2026, '2026-02-01')
    expect(s.last).toMatchObject({ to: '2025-10-12', daysAgo: 112 })
    expect(s.breakThisYear).toBe(false)
  })

  it('reads "none since joining" with no break on record', () => {
    const s = breakSummary([leave('annual', '2026-03-02', '2026-03-03')], 2026, '2026-11-24', { startDate: '2026-07-01' })
    expect(s.last).toBeNull()
    expect(s.noneSinceJoining).toBe(true)
    // From the start date, not 1 January.
    expect(s.longestStretch).toBe(147)
  })
})

describe('days in lieu', () => {
  it('earns one per public holiday shift worked', () => {
    const entries = [entry('2026-12-16', 'PHW_22'), entry('2026-12-25', 'PH_08'), entry('2026-12-17', 'WD_08')]
    const rows = lieuEarnedRows(entries, HOLIDAYS, { profileId: 'p1' })
    expect(rows.map(r => [r.date, r.holidayName, r.shiftCode])).toEqual([
      ['2026-12-16', 'Day of Reconciliation', 'PHW_22'],
      ['2026-12-25', 'Christmas Day', 'PH_08'],
    ])
  })

  it('earns nothing for a vacated doctor, a locum shift, or a shift held over approved leave', () => {
    const entries = [
      entry('2026-12-16', 'PHW_22', { profile_id: null, vacated_profile_id: 'p1' }),
      entry('2026-12-25', 'PH_08', { is_locum: true }),
    ]
    expect(lieuEarnedRows(entries, HOLIDAYS, { profileId: 'p1' })).toEqual([])
    expect(lieuEarnedRows([entry('2026-12-25', 'PH_08')], HOLIDAYS, { profileId: 'p1', leaveRanges: [['2026-12-24', '2026-12-26']] })).toEqual([])
  })

  it('counts the night before a holiday only when the setting says so', () => {
    const entries = [entry('2026-12-15', 'WD_22'), entry('2026-12-15', 'WD_08')]
    expect(lieuEarnedRows(entries, HOLIDAYS, { profileId: 'p1' })).toEqual([])
    const rows = lieuEarnedRows(entries, HOLIDAYS, { profileId: 'p1', countNightBefore: true })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ date: '2026-12-15', holidayDate: '2026-12-16', nightBefore: true })
  })

  it('owes earned minus taken, never below 0', () => {
    const entries = [entry('2026-12-16', 'PHW_22'), entry('2026-12-25', 'PH_08')]
    expect(lieuBalance(entries, HOLIDAYS, [leave('time_off_in_lieu', '2027-01-05', '2027-01-05')], { profileId: 'p1' }))
      .toMatchObject({ earned: 2, taken: 1, owed: 1 })
    expect(lieuBalance([], HOLIDAYS, [leave('time_off_in_lieu', '2027-01-05', '2027-01-07')], { profileId: 'p1' }))
      .toMatchObject({ earned: 0, taken: 3, owed: 0 })
    expect(lieuBalance(entries, HOLIDAYS, [leave('time_off_in_lieu', '2027-01-05', '2027-01-05', { status: 'pending' })], { profileId: 'p1' }).taken).toBe(0)
  })

  it('gives Hours Summary the same figures per doctor', () => {
    const entries = [entry('2026-12-16', 'PHW_22'), entry('2026-12-25', 'PH_08'), entry('2026-12-25', 'PH_08', { profile_id: 'p2' })]
    const requests = [leave('time_off_in_lieu', '2027-01-05', '2027-01-05')]
    const all = lieuBalancesByProfile(entries, HOLIDAYS, requests)
    const one = lieuBalance(entries, HOLIDAYS, requests, { profileId: 'p1' })
    expect(all.p1).toEqual({ earned: one.earned, taken: one.taken, owed: one.owed })
    expect(all.p2).toEqual({ earned: 1, taken: 0, owed: 1 })
  })
})

// The live shift_types table (11 Dec 2026).
const LIVE_TYPES = [
  ['WD_08', 'weekday', false, '08'], ['WD_12', 'weekday', false, '12'], ['WD_15', 'weekday', false, '15'], ['WD_22', 'weekday', true, '22'],
  ['WE_08', 'weekend', false, '08'], ['WE_13', 'weekend', false, '13'], ['WE_20', 'weekend', true, '20'],
  ['PHW_08', 'PH_weekday', false, '08'], ['PHW_12', 'PH_weekday', false, '12'], ['PHW_15', 'PH_weekday', false, '15'], ['PHW_22', 'PH_weekday', true, '22'],
  ['PH_08', 'PH', false, '08'], ['PH_13', 'PH', false, '13'], ['PH_20', 'PH', true, '20'],
].map(([code, day_type, is_night_shift, h]) => ({ code, day_type, is_night_shift, start_time: `${h}:00:00`, is_active: true }))

describe('shifts worked', () => {
  it('puts every live shift type on exactly one line, from its own fields', () => {
    const { groups, unplaced } = shiftLines(LIVE_TYPES)
    expect(unplaced).toEqual([])
    const keys = groups.flatMap(g => g.lines.map(l => l.key))
    expect(keys).toHaveLength(LIVE_TYPES.length)
    expect(new Set(keys).size).toBe(LIVE_TYPES.length)
    expect(groups.map(g => [g.label, g.lines.map(l => l.label)])).toEqual([
      ['Weekdays', ['08h-18h', '12h-22h', '15h-01h', '22h-10h']],
      ['Weekends', ['08h-20h', '13h-23h', '20h-10h']],
      ['Public holiday on a weekday', ['08h-18h', '12h-22h', '15h-01h', '22h-10h']],
      ['Public holiday on a weekend', ['08h-20h', '13h-23h', '20h-10h']],
    ])
    expect(shiftLineOf(null)).toBeNull()
  })

  it('reports a shift type that fits no line instead of dropping it', () => {
    const odd = { code: 'X_09', day_type: 'training', is_night_shift: false, start_time: '09:00:00' }
    expect(shiftLines([...LIVE_TYPES, odd]).unplaced).toEqual([odd])
  })

  it('counts the year, skipping locum shifts, other years, other people and shifts on leave', () => {
    const entries = [
      entry('2026-11-02', 'WD_08'), entry('2026-11-03', 'WD_08'), entry('2026-11-07', 'WE_20'),
      entry('2026-12-25', 'PH_08'),
      entry('2026-11-04', 'WD_12', { counts_toward_contract_hours: false }),
      entry('2025-11-04', 'WD_12'),
      entry('2026-11-05', 'WD_15', { profile_id: 'p2' }),
      entry('2026-11-10', 'WD_22'),
    ]
    const { counts, total, nights, months } = shiftCounts(entries, { profileId: 'p1', year: 2026, leaveRanges: [['2026-11-10', '2026-11-10']] })
    expect(counts).toEqual({ 'weekday:08': 2, 'weekend:20n': 1, 'PH:08': 1 })
    expect(total).toBe(4)
    expect(nights).toBe(1)
    expect(months[10].total).toBe(3)
    expect(months[11].total).toBe(1)
  })

  it('keeps a shift worked as a locum during leave, as Hours Summary does', () => {
    const entries = [entry('2026-11-10', 'WD_08', { is_locum: true })]
    expect(shiftCounts(entries, { profileId: 'p1', year: 2026, leaveRanges: [['2026-11-10', '2026-11-10']] }).total).toBe(1)
  })

  it('balances: lines add up to each month, months add up to the year, nights to the nights', () => {
    const lines = shiftLines(LIVE_TYPES)
    const types = Object.fromEntries(LIVE_TYPES.map(t => [t.code, t]))
    const entries = []
    let n = 0
    for (let m = 1; m <= 12; m++) {
      for (const code of Object.keys(types)) {
        if ((m + code.length + n++) % 3 === 0) continue
        entries.push({ ...entry(`2026-${String(m).padStart(2, '0')}-${String((n % 27) + 1).padStart(2, '0')}`, 'WD_08'), shift_types: types[code] })
      }
    }
    const year = shiftCounts(entries, { profileId: 'p1', year: 2026 })
    let sum = 0
    for (const month of year.months) {
      const shifts = breakdownGroups('shifts', { lines, tally: month })
      const nights = breakdownGroups('nights', { lines, tally: month })
      expect(shifts.total).toBe(month.total)
      expect(shifts.groups.reduce((s, g) => s + g.lines.reduce((a, l) => a + l.count, 0), 0)).toBe(month.total)
      expect(nights.total).toBe(month.nights)
      sum += month.total
    }
    expect(sum).toBe(year.total)
    expect(breakdownGroups('shifts', { lines, tally: { byLine: year.counts } }).total).toBe(year.total)
  })

  it('names the nights by day type, each with its own start', () => {
    const lines = shiftLines(LIVE_TYPES)
    const { groups } = breakdownGroups('nights', { lines, tally: { byLine: { 'weekday:22n': 3, 'PH:20n': 1 } } })
    expect(groups[0].lines.map(l => [l.label, l.count])).toEqual([
      ['Weekdays · 22h-10h', 3], ['Weekends · 20h-10h', 0], ['Public holiday on a weekday · 22h-10h', 0], ['Public holiday on a weekend · 20h-10h', 1],
    ])
  })
})

describe('leave by month', () => {
  it('splits each month into leave and sick, and the Leave tab adds up to both', () => {
    const requests = [
      leave('annual', '2026-01-26', '2026-02-06', { annual_leave_days: 10 }),
      leave('sick', '2026-02-10', '2026-02-11'),
      leave('study', '2026-02-20', '2026-02-20'),
      leave('weekend_exception', '2026-02-21', '2026-02-22'),
      leave('annual', '2026-03-02', '2026-03-03', { status: 'pending', annual_leave_days: 2 }),
    ]
    const months = leaveCounts(requests, 2026)
    expect(months[0]).toEqual({ byType: { annual: 5 }, leave: 5, sick: 0 })
    expect(months[1]).toEqual({ byType: { annual: 5, sick: 2, study: 1 }, leave: 6, sick: 2 })
    expect(months[2].leave + months[2].sick).toBe(0)
    for (const m of months) {
      const view = breakdownGroups('leave', { leave: m })
      expect(view.total).toBe(m.leave + m.sick)
      expect(view.groups[0].lines.slice(0, 2).map(l => l.key)).toEqual(['annual', 'sick'])
    }
    // The twelve months agree with the totals card's annual leave booked.
    expect(months.reduce((s, m) => s + (m.byType.annual || 0), 0)).toBe(leaveTotals(requests, 2026, '2026-12-11', 22).daysBooked)
  })
})

describe('on call', () => {
  it('lists a consultant\'s on-call days', () => {
    const entries = [
      entry('2026-11-02', 'WD_08', { profile_id: null, consultant_profile_id: 'c1' }),
      entry('2026-11-02', 'WD_12', { profile_id: null, consultant_profile_id: 'c1' }),
      entry('2026-11-03', 'WD_08', { profile_id: null, consultant_profile_id: 'c2' }),
    ]
    expect(onCallDates(entries, 'c1', 2026)).toEqual(['2026-11-02'])
  })
})

describe('leave record', () => {
  it('lists every request touching the year, newest first, without weekend-off requests', () => {
    const requests = [
      leave('annual', '2026-02-02', '2026-02-06'),
      leave('sick', '2026-09-09', '2026-09-09', { status: 'cancelled' }),
      leave('study', '2025-12-30', '2026-01-02'),
      leave('annual', '2025-06-01', '2025-06-05'),
      leave('weekend_exception', '2026-05-16', '2026-05-17'),
    ]
    const rows = leaveRecord(requests, 2026)
    expect(rows.map(r => r.date_from)).toEqual(['2026-09-09', '2026-02-02', '2025-12-30'])
  })

  it('describes the cover on the shifts a request vacated', () => {
    const request = leave('sick', '2026-11-18', '2026-11-19')
    const opts = { profileId: 'p1', publishedMonths: new Set(['2026-11']), today: '2026-11-24' }
    const vacated = extra => entry('2026-11-18', 'WD_08', { profile_id: null, vacated_profile_id: 'p1', vacated_leave_request_id: request.id, ...extra })

    expect(coverSummary(coverForRequest(request, [vacated({ is_locum: true })], opts))).toBe('08h00 · open locum slot')
    expect(coverSummary(coverForRequest(request, [vacated({ is_locum: true, locum_name: 'Dr Smith' })], opts))).toBe('08h00 · locum')
    expect(coverSummary(coverForRequest(request, [vacated({ profile_id: 'p2' })], opts))).toBe('08h00 · covered by a colleague')
    expect(coverSummary(coverForRequest(request, [vacated()], opts))).toBe('08h00 · not covered')
    // Still on the shift while on approved leave: nobody is covering it.
    expect(coverSummary(coverForRequest(request, [entry('2026-11-19', 'WD_12')], opts))).toBe('12h00 · not covered')
    expect(coverSummary(coverForRequest(request, [vacated({ profile_id: 'p2' }), entry('2026-11-19', 'WD_12')], opts))).toBe('2 shifts · 1 not covered')
  })

  it('reads "Off roster" for a rostered period with no shift, and "Not yet rostered" ahead of the roster', () => {
    const opts = { profileId: 'p1', publishedMonths: new Set(['2026-11']), today: '2026-11-24' }
    expect(coverSummary(coverForRequest(leave('annual', '2026-11-10', '2026-11-12'), [], opts))).toBe('Off roster')
    expect(coverSummary(coverForRequest(leave('annual', '2026-12-14', '2026-12-18'), [], opts))).toBe('Not yet rostered')
    expect(coverSummary(coverForRequest(leave('annual', '2026-02-02', '2026-02-06'), [], opts))).toBe('Off roster')
  })
})

describe('year at a glance', () => {
  const days = buildYearDays(2026, {
    requests: [leave('sick', '2026-11-18', '2026-11-18'), leave('annual', '2026-11-18', '2026-11-20'), leave('annual', '2026-01-05', '2026-01-06', { status: 'pending' })],
    holidays: HOLIDAYS,
    entries: [entry('2026-11-18', 'WD_08'), entry('2026-11-21', 'WE_08', { profile_id: null, consultant_profile_id: 'p1' })],
    profileId: 'p1',
    lateDates: new Set(['2026-11-02']),
  })
  const on = date => days.find(d => d.date === date)

  it('has one entry per day', () => {
    expect(days).toHaveLength(365)
  })

  it('marks leave, weekends, holidays, shifts, on-call days and late arrivals', () => {
    expect(on('2026-11-18')).toMatchObject({ leaveGroup: 'annual', weekend: false })
    expect(on('2026-11-18').shift.shift_types.code).toBe('WD_08')
    expect(on('2026-11-21')).toMatchObject({ weekend: true, onCall: true, leave: null })
    expect(on('2026-12-25').holidayName).toBe('Christmas Day')
    expect(on('2026-11-02').late).toBe(true)
    // Pending leave is not shown as leave.
    expect(on('2026-01-05').leave).toBeNull()
  })

  it('lays the days out as Monday-to-Sunday week columns and as months', () => {
    const columns = yearWeekColumns(days)
    // 1 January 2026 is a Thursday.
    expect(columns[0].map(d => d?.date ?? null)).toEqual([null, null, null, '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'])
    expect(columns.flat().filter(Boolean)).toHaveLength(365)
    expect(daysByMonth(days).map(m => m.length)).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])
  })
})

describe('Leave tab columns: shifts affected and cover note', () => {
  const opts = { profileId: 'p1', publishedMonths: new Set(['2026-11']), today: '2026-11-24' }
  const ST12 = { code: 'WD_12', day_type: 'weekday', is_night_shift: false, start_time: '12:00:00', end_time: '22:00:00' }
  const shiftOn = (date, extra) => ({ id: `s-${date}`, roster_month_id: 'm', date, shift_types: ST12, ...extra })

  it('names one shift by its times, more by a count', () => {
    const r = leave('sick', '2026-11-25', '2026-11-26')
    const one = coverForRequest(r, [shiftOn('2026-11-25', { profile_id: null, vacated_profile_id: 'p1', vacated_leave_request_id: r.id })], opts)
    expect(shiftsAffected(one)).toBe('12h–22h')
    const two = coverForRequest(r, [
      shiftOn('2026-11-25', { profile_id: null, vacated_profile_id: 'p1', vacated_leave_request_id: r.id }),
      shiftOn('2026-11-26', { profile_id: 'p2', vacated_profile_id: 'p1', vacated_leave_request_id: r.id }),
    ], opts)
    expect(shiftsAffected(two)).toBe('2 shifts affected')
    expect(coverNote(two)).toBe('1 of 2 not covered')
    expect(shiftsAffected(coverForRequest(leave('annual', '2026-11-10', '2026-11-12'), [], opts))).toBe('—')
  })

  it('reads Covered, Not covered, Off roster or Not yet rostered', () => {
    const r = leave('sick', '2026-11-25', '2026-11-25')
    const covered = coverForRequest(r, [shiftOn('2026-11-25', { profile_id: 'p2', vacated_profile_id: 'p1', vacated_leave_request_id: r.id })], opts)
    expect(coverNote(covered)).toBe('Covered')
    const notCovered = coverForRequest(r, [shiftOn('2026-11-25', { profile_id: null, is_locum: true, vacated_profile_id: 'p1', vacated_leave_request_id: r.id })], opts)
    expect(coverNote(notCovered)).toBe('Not covered')
    expect(coverNote(coverForRequest(leave('annual', '2026-11-10', '2026-11-12'), [], opts))).toBe('Off roster')
    expect(coverNote(coverForRequest(leave('annual', '2026-12-14', '2026-12-18'), [], opts))).toBe('Not yet rostered')
  })
})

describe('affectedShiftLines', () => {
  it('lists each affected shift with its times and who covered it', () => {
    const opts = { profileId: 'p1', publishedMonths: new Set(['2026-11']), today: '2026-11-24' }
    const ST12 = { code: 'WD_12', start_time: '12:00:00', end_time: '22:00:00' }
    const r = leave('sick', '2026-11-24', '2026-11-27')
    const v = (date, extra) => ({ id: `v-${date}`, roster_month_id: 'm', date, shift_types: ST12, profile_id: null, vacated_profile_id: 'p1', vacated_leave_request_id: r.id, ...extra })
    const cover = coverForRequest(r, [
      v('2026-11-24'),
      v('2026-11-25', { profile_id: 'p2' }),
      v('2026-11-26', { is_locum: true, locum_name: '[Dr Smith]' }),
    ], opts)
    expect(shiftsAffected(cover)).toBe('3 shifts affected')
    expect(coverNote(cover)).toBe('1 of 3 not covered')
    expect(affectedShiftLines(cover, { p2: 'Bo Adams' })).toEqual([
      { entryId: 'v-2026-11-24', rosterMonthId: 'm', date: '2026-11-24', time: '12h–22h', note: 'Not covered' },
      { entryId: 'v-2026-11-25', rosterMonthId: 'm', date: '2026-11-25', time: '12h–22h', note: 'Covered by Bo Adams' },
      { entryId: 'v-2026-11-26', rosterMonthId: 'm', date: '2026-11-26', time: '12h–22h', note: 'Locum · Dr Smith' },
    ])
  })
})

describe('pending requests are a queue, not a year total', () => {
  it('counts a pending request for next year in this year\'s view, and says where it falls', () => {
    const next = leave('single_day', '2027-01-18', '2027-01-18', { status: 'pending' })
    const t = leaveTotals([next], 2026, '2026-12-07', 22)
    expect(t.pendingRequests).toBe(1)
    expect(t.pendingElsewhere.map(r => r.id)).toEqual([next.id])
    // In 2027 itself it is in the year, so nothing to point at.
    const t27 = leaveTotals([next], 2027, '2026-12-07', 22)
    expect(t27).toMatchObject({ pendingRequests: 1, pendingElsewhere: [] })
  })

  it('leaves out a pending request that ended before the year shown and before today', () => {
    const old = leave('annual', '2025-03-02', '2025-03-06', { status: 'pending' })
    expect(leaveTotals([old], 2026, '2026-12-07', 22).pendingRequests).toBe(0)
  })
})

describe('requestInYear: a request belongs to the years it touches and the year it was dealt with', () => {
  const r = { leave_type: 'single_day', status: 'rejected', date_from: '2027-01-18', date_to: '2027-01-19', created_at: '2026-12-03T09:12:08Z', reviewed_at: '2026-12-07T15:10:30Z' }
  it('shows in the year it was made or decided, and the year it applies to', () => {
    expect(requestInYear(r, 2026)).toBe(true)
    expect(requestInYear(r, 2027)).toBe(true)
    expect(requestInYear(r, 2025)).toBe(false)
  })
  it('counts a cancellation the same way', () => {
    const c = { ...r, created_at: '2025-11-01T08:00:00Z', reviewed_at: '2025-11-02T08:00:00Z', cancelled_at: '2026-12-01T08:00:00Z' }
    expect(requestInYear(c, 2026)).toBe(true)
    expect(requestInYear(c, 2025)).toBe(true)
  })
  it('puts it on My year\'s Leave tab in both years', () => {
    expect(leaveRecord([r], 2026)).toHaveLength(1)
    expect(leaveRecord([r], 2027)).toHaveLength(1)
  })
})

describe('dayPill', () => {
  const st = { code: 'WE_13', start_time: '13:00:00' }
  it('leave wins over a shift; a held shift shows its start; on call shows OC; off is null', () => {
    expect(dayPill({ leave: { leave_type: 'sick' }, shift: { profile_id: 'me', shift_types: st } }, 'me', () => 'SK')).toEqual({ kind: 'leave', text: 'SK', leaveType: 'sick' })
    expect(dayPill({ shift: { profile_id: 'me', shift_types: st } }, 'me')).toEqual({ kind: 'shift', text: '13h', code: 'WE_13', adjusted: false })
    expect(dayPill({ shift: { profile_id: 'me', start_time_override: '14:00:00', shift_types: st } }, 'me')).toMatchObject({ text: '14h*', adjusted: true })
    expect(dayPill({ shift: { profile_id: 'other', vacated_profile_id: 'me', shift_types: st } }, 'me')).toBeNull()
    expect(dayPill({ onCall: true }, 'me')).toEqual({ kind: 'oncall', text: 'OC' })
    expect(dayPill({}, 'me')).toBeNull()
  })
})

describe('monthKeyItems', () => {
  const st = (code, start, end, night = false) => ({ code, start_time: start, end_time: end, is_night_shift: night })
  const shift = (shift_types, extra = {}) => ({ profile_id: 'me', shift_types, ...extra })
  it('lists only what the month holds: shift starts with times, leave types, changed times, late arrivals and empty days', () => {
    const days = [
      { date: '2026-11-02', shift: shift(st('WD_22', '22:00', '08:00', true)) },
      { date: '2026-11-03', shift: shift(st('WD_08', '08:00', '18:00')) },
      { date: '2026-11-04', shift: shift(st('WE_08', '08:00', '20:00')), late: true },
      { date: '2026-11-05', shift: shift(st('WD_12', '12:00', '22:00'), { start_time_override: '13:00' }) },
      { date: '2026-11-06', leave: { leave_type: 'sick' } },
      { date: '2026-11-07', leave: { leave_type: 'sick' } },
      { date: '2026-11-08' },
    ]
    const k = monthKeyItems(days, 'me', { showLate: true })
    expect(k.shifts.map(s => [s.label, s.starts.map(x => x.start)])).toEqual([['Day', ['08']], ['Night', ['22']]])
    expect(k.leave).toEqual(['sick'])
    expect(k).toMatchObject({ adjusted: true, late: true, empty: true, onCall: false })
  })
  it('groups the weekend and public holiday starts with their weekday kind', () => {
    const days = [
      { date: '2026-11-02', shift: shift(st('WD_12', '12:00', '22:00')) },
      { date: '2026-11-07', shift: shift(st('WE_13', '13:00', '23:00')) },
      { date: '2026-11-03', shift: shift(st('WD_15', '15:00', '01:00')) },
      { date: '2026-11-08', shift: shift(st('WE_20', '20:00', '08:00', true)) },
      { date: '2026-11-04', shift: shift(st('WD_22', '22:00', '08:00', true)) },
    ]
    expect(monthKeyItems(days, 'me').shifts.map(s => [s.label, s.starts.map(x => x.start)])).toEqual([['Midday', ['12', '13']], ['Late', ['15']], ['Night', ['20', '22']]])
  })
  it('leaves out leave, late arrivals and changed times when the month has none', () => {
    const k = monthKeyItems([{ date: '2026-11-03', shift: shift(st('WD_08', '08:00', '18:00')), late: true }], 'me')
    expect(k).toMatchObject({ leave: [], late: false, adjusted: false, empty: false })
  })
})
