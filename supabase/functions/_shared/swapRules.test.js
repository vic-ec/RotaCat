import { describe, it, expect } from 'vitest'
import {
  checkSwap, swapExpiresAt, swapEntriesWindow, shiftStartMs, shiftEndMs, basicSwapClash, swapParticipantProblem,
} from './swapRules.js'

// The live shift_types and constraints values (6 Dec 2026).
const T = (code, start, end, hours, night, rank) => ({ code, start_time: `${start}:00`, end_time: `${end}:00`, duration_hours: hours, is_night_shift: night, shift_rank: rank })
const shiftTypes = {
  WD_08: T('WD_08', '08:00', '18:00', 10, false, 1),
  WD_12: T('WD_12', '12:00', '22:00', 10, false, 2),
  WD_15: T('WD_15', '15:00', '01:00', 10, false, 3),
  WD_22: T('WD_22', '22:00', '10:00', 12, true, 4),
  WE_08: T('WE_08', '08:00', '20:00', 12, false, 1),
  WE_13: T('WE_13', '13:00', '23:00', 10, false, 2),
  WE_20: T('WE_20', '20:00', '10:00', 14, true, 4),
  PHW_08: T('PHW_08', '08:00', '18:00', 10, false, 1),
}
const constraints = {
  post_call_gap_hours: '46', min_days_off_per_month: '9', max_consecutive_day_shifts: '6', night_block_max: '3',
  forward_rotation_enforced: 'true',
  shift_rank_order: 'WD_08:1,WE_08:1,PH_08:1,WD_12:2,WE_13:2,PH_13:2,WD_15:3,WD_22:4,WE_20:4,PH_20:4',
  min_hours_full_time: '220', max_hours_full_time: '246', min_hours_five_eighths: '108', max_hours_five_eighths: '118',
  min_hours_psych_overtime: '64', max_hours_psych_overtime: '72',
  registrar_teaching_day: '3', registrar_wednesday_hard_block: 'WD_12',
  registrar_wednesday_allowed_if_necessary: 'WD_08,WD_15,WD_22', registrar_teaching_skip_ph: 'true',
  cosmo_psych_allowed_shifts: 'WE_08,WE_13,WE_20,PH_08,PH_13,PH_20,WD_22', swap_groups_enforced: 'true',
}
const P = (id, extra = {}) => ({ id, name: id, surname: id, role: 'doctor', category: 'MO', contract_type: 'full', swap_group: 'senior', is_active: true, is_approved: true, ...extra })
const baseProfiles = {
  Dlamini: P('Dlamini'), Jacobs: P('Jacobs'), Reg: P('Reg', { category: 'Registrar' }),
  Intern: P('Intern', { category: 'Intern', swap_group: 'junior' }),
  Cons: P('Cons', { category: 'Consultant' }),
  Locum: P('Locum', { role: 'locum', category: null, swap_group: 'locum' }),
  Clerk: P('Clerk', { role: 'clerk', category: null }),
  Gone: P('Gone', { is_active: false }),
  Overtime: P('Overtime', { category: 'Intern', swap_group: 'junior', contract_type: 'Junior_Doctor_Overtime' }),
  Junior: P('Junior', { category: 'Intern', swap_group: 'junior' }),
}
const rosterMonths = { nov: { status: 'published' }, dec: { status: 'published' }, jan: { status: 'published' }, draft: { status: 'draft' } }
const monthIdOf = date => ({ '2026-11': 'nov', '2026-12': 'dec', '2027-01': 'jan' })[date.slice(0, 7)]
let seq = 0
const E = (profile_id, date, code, extra = {}) => ({
  id: `e${++seq}`, profile_id, date, shift_type_id: code, roster_month_id: monthIdOf(date),
  is_locum: false, counts_toward_contract_hours: true, extra_hours: 0, ...extra,
})
// Long before every shift used below, so the 48-hour rule stays out of the way.
const NOW = '2026-11-20T08:00:00Z'

function run({ a, b = null, others = [], kind = 'swap', covererId = null, profiles = baseProfiles, ...rest }) {
  return checkSwap({
    kind, requesterEntry: a, targetEntry: b, covererId, entries: [a, ...(b ? [b] : []), ...others],
    shiftTypes, rosterMonths, profiles, constraints, now: NOW, ...rest,
  })
}
const codes = r => r.findings.map(f => f.code)

describe('shift times', () => {
  it('reads a shift in South African time and rolls a late end to the next day', () => {
    const late = E('Dlamini', '2026-12-17', 'WD_15')
    expect(new Date(shiftStartMs(late, shiftTypes)).toISOString()).toBe('2026-12-17T13:00:00.000Z')
    expect(new Date(shiftEndMs(late, shiftTypes)).toISOString()).toBe('2026-12-17T23:00:00.000Z')
    const night = E('Dlamini', '2026-12-31', 'WD_22')
    expect(new Date(shiftEndMs(night, shiftTypes)).toISOString()).toBe('2027-01-01T08:00:00.000Z')
  })
  it('uses a time override when the shift has one', () => {
    const e = E('Dlamini', '2026-12-17', 'WD_08', { start_time_override: '10:00:00', end_time_override: '18:00:00' })
    expect(new Date(shiftStartMs(e, shiftTypes)).toISOString()).toBe('2026-12-17T08:00:00.000Z')
  })
  it('expires 48 hours before the shift, or at its start when made inside 48 hours', () => {
    const e = E('Dlamini', '2026-12-17', 'WD_08')
    expect(swapExpiresAt(e, shiftTypes, '2026-12-01T00:00:00Z')).toBe('2026-12-15T06:00:00.000Z')
    expect(swapExpiresAt(e, shiftTypes, '2026-12-16T12:00:00Z')).toBe('2026-12-17T06:00:00.000Z')
  })
  it('loads the month before to the month after, across a year end', () => {
    expect(swapEntriesWindow(['2026-12-30', '2027-01-02'])).toEqual({ from: '2026-11-01', to: '2027-02-28' })
  })
})

describe('checkSwap: clean', () => {
  it('passes a like-for-like swap and reports unchanged hours', () => {
    const a = E('Dlamini', '2026-12-15', 'WD_08')
    const b = E('Jacobs', '2026-12-17', 'WD_08')
    const r = run({ a, b })
    expect(r.tier).toBe('clean')
    expect(r.findings).toEqual([])
    expect(r.hours.Dlamini).toEqual([{ month: '2026-12', before: 10, after: 10 }])
  })
  it('lets an MO swap with a Registrar', () => {
    const r = run({ a: E('Dlamini', '2026-12-15', 'WD_08'), b: E('Reg', '2026-12-17', 'WD_08') })
    expect(r.tier).toBe('clean')
  })
})

describe('checkSwap: a senior and a junior', () => {
  const a = () => E('Dlamini', '2026-12-15', 'WD_08')
  const b = () => E('Intern', '2026-12-17', 'WD_12')
  const seniorIds = ['Dlamini', 'Jacobs', 'Reg']
  const mate = (who, date, code) => E(who, date, code)
  it('goes to an administrator when both shifts keep a senior', () => {
    const [x, y] = [a(), b()]
    const r = run({ a: x, b: y, cover: { entries: [x, y, mate('Jacobs', '2026-12-15', 'WD_08')], seniorIds } })
    expect(r.tier).toBe('admin')
    expect(r.findings.map(f => f.code)).toEqual(['cross_group'])
  })
  it('still runs every other rule, so leave blocks it and other alerts are listed', () => {
    const [x, y] = [a(), b()]
    const cover = { entries: [x, y, mate('Jacobs', '2026-12-15', 'WD_08')], seniorIds }
    const onLeave = run({ a: x, b: y, cover, leave: [{ profile_id: 'Intern', date_from: '2026-12-15', date_to: '2026-12-15' }] })
    expect(onLeave.tier).toBe('blocked')
    // Dlamini takes 12:00 on the 17th and has 08:00 on the 18th: an earlier start the next day.
    const next = E('Dlamini', '2026-12-18', 'WD_08')
    const r = run({ a: x, b: y, others: [next], cover })
    expect(r.findings.map(f => f.code)).toEqual(expect.arrayContaining(['cross_group', 'backward_rotation']))
    expect(r.findings.find(f => f.code === 'backward_rotation').dates).toEqual(['2026-12-17', '2026-12-18'])
  })
  it('is blocked when the senior leaves a shift with no other senior', () => {
    const [x, y] = [a(), b()]
    const r = run({ a: x, b: y, cover: { entries: [x, y, mate('Junior', '2026-12-15', 'WD_08'), mate('Jacobs', '2026-12-15', 'WD_12')], seniorIds } })
    expect(r.tier).toBe('blocked')
    expect(r.findings.filter(f => f.tier === 'blocked').map(f => f.code)).toEqual(['senior_cover'])
  })
  it('does not count a locum as senior cover', () => {
    const [x, y] = [a(), b()]
    const r = run({ a: x, b: y, cover: { entries: [x, y, { ...mate('Jacobs', '2026-12-15', 'WD_08'), is_locum: true }], seniorIds } })
    expect(r.tier).toBe('blocked')
  })
  it('stays blocked when nobody says who else is on the shifts', () => {
    const r = run({ a: a(), b: b() })
    expect(r.findings.map(f => f.code)).toContain('swap_group')
  })
})

describe('checkSwap: blocked (4.1)', () => {
  const a = () => E('Dlamini', '2026-12-15', 'WD_08')
  it.each([
    ['a junior', 'Intern', 'swap_group'],
    ['a consultant', 'Cons', 'participant_consultant'],
    ['a locum', 'Locum', 'participant_locum'],
    ['a clerk', 'Clerk', 'participant_clerk'],
    ['an inactive doctor', 'Gone', 'participant_inactive'],
  ])('refuses %s', (_label, who, code) => {
    const r = run({ a: a(), b: E(who, '2026-12-17', 'WD_08') })
    expect(r.tier).toBe('blocked')
    expect(codes(r)).toContain(code)
  })
  it('refuses an unapproved requester', () => {
    const profiles = { ...baseProfiles, Dlamini: P('Dlamini', { is_approved: false }) }
    expect(codes(run({ a: a(), b: E('Jacobs', '2026-12-17', 'WD_08'), profiles }))).toContain('participant_inactive')
  })
  it('refuses a shift on a roster that is not published, either side', () => {
    const draft = E('Jacobs', '2026-12-17', 'WD_08', { roster_month_id: 'draft' })
    expect(codes(run({ a: a(), b: draft }))).toContain('not_published')
    expect(codes(run({ a: E('Dlamini', '2026-12-15', 'WD_08', { roster_month_id: 'draft' }), b: E('Jacobs', '2026-12-17', 'WD_08') }))).toContain('not_published')
  })
  it('refuses a binned roster month', () => {
    const r = run({ a: a(), b: E('Jacobs', '2026-12-17', 'WD_08'), rosterMonths: { ...rosterMonths, dec: { status: 'published', deleted_at: '2026-12-01' } } })
    expect(codes(r)).toContain('not_published')
  })
  it('refuses a shift that has started', () => {
    const r = run({ a: a(), b: E('Jacobs', '2026-12-17', 'WD_08'), now: '2026-12-15T06:00:00Z' })
    expect(codes(r)).toContain('started')
  })
  it('refuses a locum entry, a paid locum shift and a vacated entry', () => {
    expect(codes(run({ a: a(), b: E('Jacobs', '2026-12-17', 'WD_08', { is_locum: true }) }))).toContain('locum_entry')
    expect(codes(run({ a: a(), b: E('Jacobs', '2026-12-17', 'WD_08', { counts_toward_contract_hours: false }) }))).toContain('paid_locum_shift')
    expect(codes(run({ a: a(), b: E('Jacobs', '2026-12-17', 'WD_08', { vacated_profile_id: 'Reg' }) }))).toContain('vacated_entry')
  })
  it('refuses two shifts on one day for either doctor', () => {
    const b = E('Jacobs', '2026-12-17', 'WD_08')
    expect(codes(run({ a: a(), b, others: [E('Dlamini', '2026-12-17', 'WD_15')] }))).toContain('same_day')
    expect(codes(run({ a: a(), b, others: [E('Jacobs', '2026-12-15', 'WD_15')] }))).toContain('same_day')
  })
  it('refuses a doctor on approved leave that day, and only then', () => {
    const b = E('Jacobs', '2026-12-17', 'WD_08')
    const leave = [{ profile_id: 'Dlamini', date_from: '2026-12-16', date_to: '2026-12-18' }]
    const r = run({ a: a(), b, leave })
    expect(r.findings.find(f => f.code === 'on_leave').doctorId).toBe('Dlamini')
    expect(run({ a: a(), b, leave: [{ profile_id: 'Dlamini', date_from: '2026-12-18', date_to: '2026-12-19' }] }).tier).toBe('clean')
  })
  it('post-call: the shift taken falls too soon after a night already held', () => {
    // Night Mon 14 ends Tue 15 10:00; 46h later is Thu 17 08:00.
    const night = E('Jacobs', '2026-12-14', 'WD_22')
    const r = run({ a: E('Dlamini', '2026-12-16', 'WD_08'), b: E('Jacobs', '2026-12-21', 'WD_08'), others: [night] })
    expect(r.tier).toBe('blocked')
    expect(r.findings.find(f => f.code === 'post_call').doctorId).toBe('Jacobs')
    // Thu 17 08:00 is exactly 46 hours on: allowed.
    expect(run({ a: E('Dlamini', '2026-12-17', 'WD_08'), b: E('Jacobs', '2026-12-21', 'WD_08'), others: [night] }).tier).toBe('clean')
  })
  it('post-call: a night taken falls too close before a shift already held', () => {
    const r = run({ a: E('Dlamini', '2026-12-14', 'WD_22'), b: E('Jacobs', '2026-12-21', 'WD_08'), others: [E('Jacobs', '2026-12-16', 'WD_12')] })
    expect(r.findings.find(f => f.code === 'post_call').doctorId).toBe('Jacobs')
  })
  it('post-call across a month end, both ways', () => {
    // Held night Thu 31 Dec; takes Sat 2 Jan 08:00 (needs Sat 2 Jan 08:00 + ... rest until Sat 08:00 → 46h from Fri 10:00 is Sun 08:00).
    const held = E('Jacobs', '2026-12-31', 'WD_22')
    const r1 = run({ a: E('Dlamini', '2027-01-02', 'WE_08'), b: E('Jacobs', '2027-01-09', 'WE_08'), others: [held, E('Dlamini', '2027-01-03', 'WE_08'), E('Jacobs', '2027-01-10', 'WE_08')] })
    expect(codes(r1)).toContain('post_call')
    // Takes the night of Thu 31 Dec; already works Sat 2 Jan.
    const r2 = run({ a: E('Dlamini', '2026-12-31', 'WD_22'), b: E('Jacobs', '2026-12-10', 'WD_08'), others: [E('Jacobs', '2027-01-02', 'WE_08')] })
    expect(r2.findings.find(f => f.code === 'post_call').doctorId).toBe('Jacobs')
  })
  it('post-call allows the next night of a run, but not a night after one day off', () => {
    const held = E('Jacobs', '2026-12-14', 'WD_22')
    expect(run({ a: E('Dlamini', '2026-12-15', 'WD_22'), b: E('Jacobs', '2026-12-28', 'WD_22'), others: [held] }).tier).toBe('clean')
    expect(codes(run({ a: E('Dlamini', '2026-12-16', 'WD_22'), b: E('Jacobs', '2026-12-28', 'WD_22'), others: [held] }))).toContain('post_call')
  })
  it('post-call ignores a clash the swap does not touch', () => {
    const r = run({ a: a(), b: E('Jacobs', '2026-12-17', 'WD_08'), others: [E('Jacobs', '2026-12-01', 'WD_22'), E('Jacobs', '2026-12-02', 'WD_22')] })
    expect(r.tier).toBe('clean')
  })
  it('refuses a registrar on the hard-blocked teaching-day shift, unless it is a public holiday', () => {
    const wed = '2026-12-16'
    const mk = () => ({ a: E('Dlamini', wed, 'WD_12'), b: E('Reg', '2026-12-21', 'WD_08') })
    expect(codes(run(mk()))).toContain('registrar_teaching')
    expect(run({ ...mk(), publicHolidays: [wed] }).tier).toBe('clean')
  })
  it('refuses an overtime doctor on a weekday day shift', () => {
    const r = run({ a: E('Junior', '2026-12-15', 'WD_08'), b: E('Overtime', '2026-12-19', 'WE_08'), others: [E('Overtime', '2026-12-20', 'WE_08'), E('Junior', '2026-12-20', 'WE_13')] })
    expect(r.findings.find(f => f.code === 'overtime_shift').doctorId).toBe('Overtime')
  })
  it('refuses a date on or after a scheduled leaving date, or after the last rotation ends', () => {
    const profiles = { ...baseProfiles, Jacobs: P('Jacobs', { scheduled_inactive_date: '2026-12-15' }) }
    expect(codes(run({ a: a(), b: E('Jacobs', '2026-12-10', 'WD_08'), profiles }))).toContain('leaving')
    const rotations = [{ doctor_id: 'Jacobs', start_date: '2026-09-01', end_date: '2026-12-12' }]
    expect(codes(run({ a: a(), b: E('Jacobs', '2026-12-10', 'WD_08'), rotations }))).toContain('rotation_ended')
    const open = [...rotations, { doctor_id: 'Jacobs', start_date: '2026-12-13', end_date: null }]
    expect(run({ a: a(), b: E('Jacobs', '2026-12-10', 'WD_08'), rotations: open }).tier).toBe('clean')
  })
  it('refuses a shift locked by another open request', () => {
    const b = E('Jacobs', '2026-12-17', 'WD_08')
    expect(codes(run({ a: a(), b, lockedEntryIds: [b.id] }))).toContain('in_open_request')
  })
  it('refuses a missing shift and a swap with oneself', () => {
    expect(run({ a: null }).tier).toBe('blocked')
    expect(codes(run({ a: a(), b: E('Dlamini', '2026-12-17', 'WD_08') }))).toContain('same_doctor')
    expect(codes(run({ a: a(), kind: 'swap' }))).toContain('no_shift')
  })
})

describe('checkSwap: needs admin (4.2)', () => {
  it('cover only always needs admin and changes hours', () => {
    const a = E('Dlamini', '2026-12-15', 'WD_08')
    const r = run({ a, kind: 'cover', covererId: 'Jacobs' })
    expect(r.tier).toBe('admin')
    expect(codes(r)).toContain('cover_only')
    expect(r.hours.Jacobs).toEqual([{ month: '2026-12', before: 0, after: 10 }])
    expect(r.hours.Dlamini).toEqual([{ month: '2026-12', before: 10, after: 0 }])
  })
  it('cover is still blocked when the coverer cannot work it', () => {
    const a = E('Dlamini', '2026-12-15', 'WD_08')
    expect(run({ a, kind: 'cover', covererId: 'Intern' }).tier).toBe('blocked')
    expect(run({ a, kind: 'cover', covererId: 'Jacobs', others: [E('Jacobs', '2026-12-15', 'WD_15')] }).tier).toBe('blocked')
  })
  it('inside 48 hours of either shift', () => {
    const a = E('Dlamini', '2026-12-15', 'WD_08')
    const b = E('Jacobs', '2026-12-28', 'WD_08')
    const r = run({ a, b, now: '2026-12-13T07:00:00Z' })
    expect(r.tier).toBe('admin')
    expect(codes(r)).toEqual(['inside_48_hours'])
    expect(run({ a, b, now: '2026-12-13T05:59:00Z' }).tier).toBe('clean')
  })
  it('backward rotation, with the sentence the admin reads', () => {
    const a = E('Dlamini', '2026-12-18', 'WD_08')
    const b = E('Jacobs', '2026-12-22', 'WD_08')
    const r = run({ a, b, others: [E('Jacobs', '2026-12-17', 'WD_15')] })
    expect(r.tier).toBe('admin')
    expect(r.findings[0]).toMatchObject({ code: 'backward_rotation', doctorId: 'Jacobs' })
    expect(r.findings[0].message).toBe('Jacobs would go from a later shift on Thu 17 Dec (15:00) to an earlier one on Fri 18 Dec (08:00). Shift times should not move earlier on back-to-back days.')
  })
  it('backward rotation resets on a day off, and looks forward too', () => {
    const a = E('Dlamini', '2026-12-18', 'WD_08')
    const b = E('Jacobs', '2026-12-22', 'WD_08')
    expect(run({ a, b, others: [E('Jacobs', '2026-12-16', 'WD_15')] }).tier).toBe('clean')
    const r = run({ a: E('Dlamini', '2026-12-17', 'WD_15'), b: E('Jacobs', '2026-12-22', 'WD_08'), others: [E('Jacobs', '2026-12-18', 'WD_08')] })
    expect(codes(r)).toContain('backward_rotation')
  })
  it('more than six day shifts in a row, across a month end', () => {
    const others = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-02', '2027-01-03'].map(d => E('Jacobs', d, d.endsWith('02') || d.endsWith('03') ? 'WE_08' : 'WD_08'))
    const r = run({ a: E('Dlamini', '2027-01-01', 'PHW_08'), b: E('Jacobs', '2027-01-12', 'WD_08'), others })
    expect(r.findings.find(f => f.code === 'day_run').message).toContain('7 day shifts in a row from Mon 28 Dec')
    expect(run({ a: E('Dlamini', '2027-01-01', 'PHW_08'), b: E('Jacobs', '2027-01-12', 'WD_08'), others: others.slice(1) }).findings.some(f => f.code === 'day_run')).toBe(false)
  })
  it('more than three nights in a row', () => {
    const others = ['2026-12-14', '2026-12-15', '2026-12-16'].map(d => E('Jacobs', d, 'WD_22'))
    const r = run({ a: E('Dlamini', '2026-12-17', 'WD_22'), b: E('Jacobs', '2026-12-28', 'WD_22'), others })
    expect(codes(r)).toContain('night_run')
    expect(r.tier).toBe('admin')
  })
  it('a single night swapped in is not flagged: the 3-night block rule is not applied', () => {
    const r = run({ a: E('Dlamini', '2026-12-17', 'WD_22'), b: E('Jacobs', '2026-12-28', 'WD_22') })
    expect(r.tier).toBe('clean')
  })
  it('hours above the ceiling or below the floor, only when the swap makes it worse', () => {
    const fill = (who, n, code) => Array.from({ length: n }, (_, i) => E(who, `2026-12-${String(i + 1).padStart(2, '0')}`, code))
    // Jacobs at 240h takes a 14h night for a 10h day: 244. Fine. At 246 → 250: over.
    const a = E('Dlamini', '2026-12-30', 'WE_20')
    const b = E('Jacobs', '2026-12-28', 'WD_08')
    const over = run({ a, b, others: fill('Jacobs', 20, 'WE_08').slice(0, 19).concat([E('Jacobs', '2026-12-24', 'WD_08', { extra_hours: 8 })]) })
    expect(over.findings.find(f => f.code === 'hours_over')).toMatchObject({ doctorId: 'Jacobs' })
    expect(over.findings.find(f => f.code === 'hours_over').message).toBe('Jacobs would go from 256 to 260 hours in Dec. The most for this contract is 246.')
    // Dlamini drops from 14 to 10 hours: under the floor and worse.
    expect(codes(over)).toContain('hours_under')
    // Like for like while already under the floor: not flagged.
    expect(run({ a: E('Dlamini', '2026-12-15', 'WD_08'), b: E('Jacobs', '2026-12-17', 'WD_08') }).tier).toBe('clean')
  })
  it('counts hours in both months when the shifts are in different months', () => {
    const r = run({ a: E('Dlamini', '2026-12-30', 'WD_08'), b: E('Jacobs', '2027-01-05', 'WD_08') })
    expect(r.hours.Dlamini).toEqual([{ month: '2026-12', before: 10, after: 0 }, { month: '2027-01', before: 0, after: 10 }])
    expect(codes(r)).toContain('hours_under')
  })
  it('fewer than nine days off in the month', () => {
    const days = Array.from({ length: 22 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`)
    // Jacobs works 22 December days and gives up a January shift for one more in December.
    const others = days.map(d => E('Jacobs', d, 'WD_08'))
    const r = run({ a: E('Dlamini', '2026-12-28', 'WD_08'), b: E('Jacobs', '2027-01-05', 'WD_08'), others })
    expect(r.findings.find(f => f.code === 'days_off').message).toBe('Jacobs would have 8 days off in Dec. The least is 9.')
  })
  it('a registrar on an allowed-if-necessary teaching-day shift', () => {
    const r = run({ a: E('Dlamini', '2026-12-16', 'WD_08'), b: E('Reg', '2026-12-21', 'WD_08') })
    expect(r.tier).toBe('admin')
    expect(codes(r)).toEqual(['registrar_teaching_if_necessary'])
  })
  it('a weekend split: one day only, or day and night', () => {
    // Jacobs worked Sat+Sun; gives up the Saturday for a weekday.
    const sat = E('Jacobs', '2026-12-19', 'WE_08')
    const r = run({ a: E('Dlamini', '2026-12-15', 'WD_08'), b: sat, others: [E('Jacobs', '2026-12-20', 'WE_08')] })
    const split = r.findings.filter(f => f.code === 'weekend_split')
    expect(split.map(f => f.doctorId).sort()).toEqual(['Dlamini', 'Jacobs'])
    // Day Saturday, night Sunday.
    const mixed = run({ a: E('Dlamini', '2026-12-20', 'WE_20'), b: E('Jacobs', '2026-12-28', 'WD_22'), others: [E('Jacobs', '2026-12-19', 'WE_08')] })
    expect(mixed.findings.find(f => f.code === 'weekend_split').message).toContain('a day shift and a night shift')
  })
  it('a weekend already split, or a Saturday-only doctor, is not flagged', () => {
    // Both hold only the Saturday of different weekends and swap them.
    const r = run({ a: E('Dlamini', '2026-12-12', 'WE_08'), b: E('Jacobs', '2026-12-19', 'WE_08') })
    expect(r.findings.filter(f => f.code === 'weekend_split')).toHaveLength(2)
    const same = run({ a: E('Dlamini', '2026-12-19', 'WE_08'), b: E('Jacobs', '2026-12-19', 'WE_13') })
    expect(same.findings.some(f => f.code === 'weekend_split')).toBe(false)
    const profiles = { ...baseProfiles, Jacobs: P('Jacobs', { weekend_day_saturday_only: true }), Dlamini: P('Dlamini', { weekend_day_saturday_only: true }) }
    expect(run({ a: E('Dlamini', '2026-12-12', 'WE_08'), b: E('Jacobs', '2026-12-19', 'WE_08'), profiles }).tier).toBe('clean')
  })
  it('blocked wins over needs-admin', () => {
    const a = E('Dlamini', '2026-12-15', 'WD_08')
    const r = run({ a, kind: 'cover', covererId: 'Jacobs', leave: [{ profile_id: 'Jacobs', date_from: '2026-12-15', date_to: '2026-12-15' }] })
    expect(r.tier).toBe('blocked')
  })
})

describe('helpers', () => {
  it('basicSwapClash finds a same-day clash and leave, as the admin swap always did', () => {
    const a = E('Dlamini', '2026-12-15', 'WD_08')
    const b = E('Jacobs', '2026-12-17', 'WD_08')
    expect(basicSwapClash({ a, b, entries: [a, b] })).toBeNull()
    expect(basicSwapClash({ a, b, entries: [a, b, E('Dlamini', '2026-12-17', 'WD_15')] })).toEqual({ code: 'same_day', doctorId: 'Dlamini', date: '2026-12-17' })
    expect(basicSwapClash({ a, b, entries: [a, b], isOnLeave: (id, date) => id === 'Jacobs' && date === '2026-12-15' })).toEqual({ code: 'on_leave', doctorId: 'Jacobs', date: '2026-12-15' })
  })
  it('swapParticipantProblem', () => {
    expect(swapParticipantProblem(baseProfiles.Dlamini)).toBeNull()
    expect(swapParticipantProblem(baseProfiles.Cons)).toBe('consultant')
    expect(swapParticipantProblem(null)).toBe('not_found')
  })
})
