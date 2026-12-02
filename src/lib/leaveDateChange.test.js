import { describe, it, expect, vi } from 'vitest'
vi.mock('./supabase', () => ({ supabase: {} }))
import { partsForChange, removedDates, autoLeaveDays } from './leaveDateChange'

const REQ = { date_from: '2026-12-12', date_to: '2026-12-18' } // Sat to Fri

describe('partsForChange', () => {
  it('End early keeps the start; Start later keeps the end', () => {
    expect(partsForChange(REQ, 'end', { lastDay: '2026-12-15' }).parts).toEqual([{ from: '2026-12-12', to: '2026-12-15' }])
    expect(partsForChange(REQ, 'start', { firstDay: '2026-12-14' }).parts).toEqual([{ from: '2026-12-14', to: '2026-12-18' }])
    expect(partsForChange(REQ, 'end', { lastDay: '2026-12-18' }).error).toBeTruthy()
    expect(partsForChange(REQ, 'start', { firstDay: '2026-12-12' }).error).toBeTruthy()
  })
  it('Take days out splits the leave in two, and needs leave on both sides', () => {
    const { parts } = partsForChange(REQ, 'out', { outFrom: '2026-12-14', outTo: '2026-12-15' })
    expect(parts).toEqual([{ from: '2026-12-12', to: '2026-12-13' }, { from: '2026-12-16', to: '2026-12-18' }])
    expect(removedDates(REQ, parts)).toEqual(['2026-12-14', '2026-12-15'])
    expect(partsForChange(REQ, 'out', { outFrom: '2026-12-12', outTo: '2026-12-13' }).error).toMatch(/Start later/)
  })
})

describe('autoLeaveDays', () => {
  it('counts weekdays, less public holidays', () => {
    expect(autoLeaveDays('2026-12-12', '2026-12-18')).toBe(5)
    expect(autoLeaveDays('2026-12-12', '2026-12-13')).toBe(0)
    expect(autoLeaveDays('2026-12-12', '2026-12-18', new Set(['2026-12-16']))).toBe(4)
  })
})
