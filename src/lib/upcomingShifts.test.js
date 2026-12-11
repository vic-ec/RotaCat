import { describe, it, expect } from 'vitest'
import {
  shiftWindow, shiftKind, shiftLength, formatDuration, shiftStatus, restBetween,
  nextShift, weekDays, dayBarSpan, parseCoworker, shiftHoursLabel, shiftStartLabel,
} from './upcomingShifts'

const shift = (date, start, end, extra = {}) => ({ date, shift_type: { code: `S_${start}`, start_time: `${start}:00`, end_time: `${end}:00`, is_night_shift: false, ...extra } })
const sun = shift('2026-11-29', '08:00', '20:00')
const mon = shift('2026-11-30', '15:00', '01:00')
const wed = shift('2026-12-02', '22:00', '08:00', { is_night_shift: true })

describe('upcomingShifts', () => {
  it('rolls an end at or before the start into the next day', () => {
    const w = shiftWindow(mon)
    expect(w.start).toEqual(new Date(2026, 10, 30, 15, 0))
    expect(w.end).toEqual(new Date(2026, 11, 1, 1, 0))
    expect(shiftWindow({ date: '2026-11-30' })).toBeNull()
  })

  it('names the kind: night from the flag only, midday from 12:00, late from 15:00 or past midnight', () => {
    expect(shiftKind(sun)).toBe('day')
    expect(shiftKind(mon)).toBe('late')
    expect(shiftKind(shift('2026-11-30', '12:00', '22:00'))).toBe('midday')
    expect(shiftKind(shift('2026-11-28', '13:00', '23:00'))).toBe('midday')
    expect(shiftKind(wed)).toBe('night')
    // A 22:00 start that is not flagged is not called a night.
    expect(shiftKind(shift('2026-12-02', '22:00', '08:00'))).toBe('late')
  })

  it('formats lengths and gaps', () => {
    expect(shiftLength(sun)).toBe('12h')
    expect(shiftHoursLabel(sun)).toBe('08:00 – 20:00')
    expect(shiftStartLabel(mon)).toBe('Monday 30 November at 15:00')
    expect(formatDuration(45 * 60000)).toBe('45m')
    expect(formatDuration(130 * 60000)).toBe('2h 10m')
    expect(formatDuration(48 * 3600000)).toBe('2 days')
    expect(restBetween(sun, mon)).toBe('19h off')
    expect(restBetween(mon, wed)).toBe('1 day 21h off')
    expect(restBetween(mon, sun)).toBe('')
  })

  it('says how soon a shift is', () => {
    const today = '2026-11-29'
    expect(shiftStatus(sun, new Date(2026, 10, 29, 5, 50), today)).toBe('Today · starts in 2h 10m')
    expect(shiftStatus(sun, new Date(2026, 10, 29, 9, 0), today)).toBe('On now · 11h left')
    expect(shiftStatus(sun, new Date(2026, 10, 29, 18, 20), today)).toBe('On now · 1h left')
    expect(shiftStatus(sun, new Date(2026, 10, 29, 19, 15), today)).toBe('On now · 45m left')
    expect(shiftStatus(sun, new Date(2026, 10, 29, 21, 0), today)).toBe('Finished')
    expect(shiftStatus(mon, new Date(2026, 10, 29, 20, 0), today)).toBe('Tomorrow · starts in 19h')
    expect(shiftStatus(wed, new Date(2026, 10, 29, 9, 0), today)).toBe('In 3 days')
  })

  it('opens on the first shift that has not finished', () => {
    expect(nextShift([wed, mon, sun], new Date(2026, 10, 29, 9, 0))).toBe(sun)
    expect(nextShift([wed, mon, sun], new Date(2026, 10, 29, 20, 30))).toBe(mon)
    expect(nextShift([sun], new Date(2026, 10, 30, 9, 0))).toBeNull()
  })

  it('lays out seven days with each day’s shifts', () => {
    const days = weekDays([mon, sun, wed], '2026-11-29')
    expect(days.map(d => d.date)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
    expect(days.map(d => d.shifts.length)).toEqual([1, 1, 0, 1, 0, 0, 0])
  })

  it('places a shift on the 06:00 → 12:00 day bar without wrapping a night', () => {
    expect(dayBarSpan(sun).left).toBeCloseTo((2 / 30) * 100)
    expect(dayBarSpan(sun).width).toBeCloseTo((12 / 30) * 100)
    const night = dayBarSpan(wed)
    expect(night.left).toBeCloseTo((16 / 30) * 100)
    expect(night.left + night.width).toBeCloseTo((26 / 30) * 100)
  })

  it('reads a bracketed name as a locum', () => {
    expect(parseCoworker('[Mehl]')).toMatchObject({ name: 'Mehl', locum: true })
    expect(parseCoworker('Omar')).toMatchObject({ name: 'Omar', locum: false })
    expect(parseCoworker({ name: '[Mehl]', contactId: 'c1' })).toEqual({ name: 'Mehl', locum: true, profileId: null, contactId: 'c1' })
  })
})
