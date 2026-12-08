import { describe, it, expect } from 'vitest'
import { ecPeriodLabel, shortDay, staffStatusKey, startingDate } from './staffListHelpers'

const today = '2026-12-08'

describe('staff status', () => {
  it('is Starting while the first day in the EC is still ahead, then Active by itself', () => {
    const daniel = { is_active: true, ec_start_date: '2027-01-01', category: 'Registrar' }
    expect(startingDate(daniel, today)).toBe('2027-01-01')
    expect(staffStatusKey(daniel, { today })).toBe('starting')
    // On the day, with nothing changed on the account.
    expect(staffStatusKey(daniel, { today: '2027-01-01' })).toBe('active')
  })

  it('also covers an account that is off with a start scheduled', () => {
    expect(staffStatusKey({ is_active: false, scheduled_active_date: '2027-01-01' }, { today })).toBe('starting')
    // A scheduled start already past is simply inactive.
    expect(staffStatusKey({ is_active: false, scheduled_active_date: '2026-11-01' }, { today })).toBe('inactive')
    expect(staffStatusKey({ is_active: false }, { today })).toBe('inactive')
  })

  it('leaves everyone already here as they were', () => {
    const here = { is_active: true, ec_start_date: '2026-10-01' }
    expect(startingDate(here, today)).toBeNull()
    expect(staffStatusKey(here, { today })).toBe('active')
    expect(staffStatusKey(here, { today, onLeave: true })).toBe('on_leave')
    expect(staffStatusKey({ is_active: true }, { today })).toBe('active')
    // Not here yet beats on leave.
    expect(staffStatusKey({ is_active: true, ec_start_date: '2027-01-01' }, { today, onLeave: true })).toBe('starting')
  })

  it('writes a rotating doctor’s whole stay, with the first year when it crosses a new year', () => {
    expect(shortDay('2027-01-01')).toBe('1 Jan')
    expect(ecPeriodLabel({ category: 'Registrar', ec_start_date: '2027-01-01' }, '2027-03-31')).toBe('In EC 1 Jan – 31 Mar 2027')
    expect(ecPeriodLabel({ category: 'Intern', ec_start_date: '2026-10-01' }, '2027-03-31')).toBe('In EC 1 Oct 2026 – 31 Mar 2027')
    // No start on record, or not a rotating category: the caller keeps the end date alone.
    expect(ecPeriodLabel({ category: 'Registrar' }, '2027-03-31')).toBeNull()
    expect(ecPeriodLabel({ category: 'MO', ec_start_date: '2026-10-01' }, '2027-03-31')).toBeNull()
  })
})
