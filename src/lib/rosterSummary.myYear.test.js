import { describe, it, expect, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabase: {} }))

const { tallyRosterEntries, tallyLeaveRows, emptyRow, SUMMARY_SHIFT_CODES } = await import('./rosterSummary')
const { shiftCounts, leaveCounts, shiftLines, breakdownGroups, approvedLeaveRanges } = await import('./myYear')

// Hours Summary and My year must count the same shifts and leave for a
// doctor and month. One roster and one set of leave, through both.
const TYPES = {
  WD_08: ['weekday', false, '08', false], WD_12: ['weekday', false, '12', false], WD_15: ['weekday', false, '15', false], WD_22: ['weekday', true, '22', false],
  WE_08: ['weekend', false, '08', false], WE_13: ['weekend', false, '13', false], WE_20: ['weekend', true, '20', true],
  PHW_08: ['PH_weekday', false, '08', false], PHW_12: ['PH_weekday', false, '12', false], PHW_15: ['PH_weekday', false, '15', false], PHW_22: ['PH_weekday', true, '22', false],
  PH_08: ['PH', false, '08', false], PH_13: ['PH', false, '13', false], PH_20: ['PH', true, '20', true],
}
const st = code => {
  const [day_type, is_night_shift, h, counts_as_we_night] = TYPES[code]
  return { code, day_type, is_night_shift, start_time: `${h}:00:00`, end_time: `${h}:00:00`, duration_hours: 10, counts_as_we_night, is_active: true }
}
const entry = (date, code, extra = {}) => ({ profile_id: 'p1', date, is_locum: false, counts_toward_contract_hours: true, extra_hours: 0, shift_types: st(code), ...extra })

const entries = [
  entry('2026-03-02', 'WD_08'), entry('2026-03-03', 'WD_12'), entry('2026-03-04', 'WD_15'), entry('2026-03-05', 'WD_22'),
  entry('2026-03-07', 'WE_08'), entry('2026-03-08', 'WE_20'), entry('2026-03-14', 'WE_13'),
  entry('2026-03-21', 'PH_20'), entry('2026-03-23', 'PHW_22'), entry('2026-03-24', 'PHW_08'),
  entry('2026-03-10', 'WD_08'), // on leave: not worked
  entry('2026-03-11', 'WD_08', { counts_toward_contract_hours: false }), // locum hours
  entry('2026-03-12', 'WD_08', { profile_id: 'p2' }),
]
const requests = [
  { profile_id: 'p1', leave_type: 'annual', date_from: '2026-02-23', date_to: '2026-03-10', annual_leave_days: 12, status: 'approved' },
  { profile_id: 'p1', leave_type: 'sick', date_from: '2026-03-17', date_to: '2026-03-18', annual_leave_days: null, status: 'approved' },
]

describe('Hours Summary and My year agree', () => {
  const leaveByProfile = { p1: requests.map(r => [r.date_from, r.date_to, r.leave_type, null]) }
  const [hs] = tallyLeaveRows(
    tallyRosterEntries([emptyRow({ id: 'p1' }), emptyRow({ id: 'p2' })], entries.filter(e => e.date.startsWith('2026-03')), leaveByProfile),
    requests, { year: 2026, month: 3 },
  )
  const my = shiftCounts(entries, { profileId: 'p1', year: 2026, leaveRanges: approvedLeaveRanges(requests) })
  const march = my.months[2]
  const lines = shiftLines(Object.keys(TYPES).map(st))

  it('counts the same shift on every line', () => {
    for (const code of SUMMARY_SHIFT_CODES) {
      const key = `${TYPES[code][0]}:${TYPES[code][2]}${TYPES[code][1] ? 'n' : ''}`
      expect([code, march.byLine[key] || 0]).toEqual([code, hs.shiftsByCode[code]])
    }
    const hsTotal = Object.values(hs.shiftsByCode).reduce((s, n) => s + n, 0)
    expect(march.total).toBe(hsTotal)
  })

  it('counts nights, and weekend nights, the same way', () => {
    expect(march.nights).toBe(hs.totalNights)
    const nights = breakdownGroups('nights', { lines, tally: march }).groups[0].lines
    const weekendNights = nights.filter(l => l.key.endsWith(':20n')).reduce((s, l) => s + l.count, 0)
    expect(weekendNights).toBe(hs.totalWeekendNights)
    expect(march.nights - weekendNights).toBe(hs.totalWeekdayNights)
  })

  it('counts the same public holiday shifts', () => {
    const groups = breakdownGroups('shifts', { lines, tally: march }).groups
    const ph = groups.filter(g => g.key === 'PH' || g.key === 'PH_weekday').reduce((s, g) => s + g.total, 0)
    expect(ph).toBe(hs.totalPH)
  })

  it('counts the same leave days by type', () => {
    expect(leaveCounts(requests, 2026)[2].byType).toEqual(hs.leaveByType)
    expect(leaveCounts(requests, 2026)[1].byType).toEqual(
      tallyLeaveRows([emptyRow({ id: 'p1' })], requests, { year: 2026, month: 2 })[0].leaveByType,
    )
  })
})
