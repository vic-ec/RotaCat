import { describe, it, expect } from 'vitest'
import { easterSunday, standardSouthAfricanHolidays, missingStandardHolidays } from './publicHolidays'

describe('standardSouthAfricanHolidays', () => {
  it('finds Easter', () => {
    expect(easterSunday(2026)).toBe('2026-04-05')
    expect(easterSunday(2027)).toBe('2027-03-28')
    expect(easterSunday(2038)).toBe('2038-04-25')
  })

  it('2026: twelve holidays plus the Monday after Sunday 9 August', () => {
    const rows = standardSouthAfricanHolidays(2026)
    expect(rows.map(r => r.date)).toEqual([
      '2026-01-01', '2026-03-21', '2026-04-03', '2026-04-06', '2026-04-27', '2026-05-01', '2026-06-16',
      '2026-08-09', '2026-08-10', '2026-09-24', '2026-12-16', '2026-12-25', '2026-12-26',
    ])
    expect(rows.find(r => r.date === '2026-08-10').name).toBe("National Women's Day (observed)")
  })

  it('2027: Sunday holidays on 21 March and 26 December are each observed on the Monday', () => {
    const byDate = Object.fromEntries(standardSouthAfricanHolidays(2027).map(r => [r.date, r.name]))
    expect(byDate['2027-03-22']).toBe('Human Rights Day (observed)')
    expect(byDate['2027-03-26']).toBe('Good Friday')
    expect(byDate['2027-03-29']).toBe('Family Day')
    expect(byDate['2027-12-27']).toBe('Day of Goodwill (observed)')
    expect(Object.keys(byDate)).toHaveLength(14)
  })

  it('adds no observed day when the Monday is a holiday already (Christmas on a Sunday)', () => {
    const rows = standardSouthAfricanHolidays(2022)
    expect(rows.filter(r => r.name.includes('(observed)')).map(r => r.date)).toEqual(['2022-05-02'])
    expect(rows.find(r => r.date === '2022-12-26').name).toBe('Day of Goodwill')
  })

  it('lists only the standard holidays not on record, matching by date', () => {
    const existing = standardSouthAfricanHolidays(2027).filter(h => h.name !== 'Youth Day')
      .concat([{ date: '2027-05-19', name: 'Voting Day' }])
    expect(missingStandardHolidays(2027, existing)).toEqual([{ date: '2027-06-16', name: 'Youth Day' }])
  })
})
