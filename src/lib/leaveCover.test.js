import { describe, it, expect, vi, beforeEach } from 'vitest'

const resolveVacancy = vi.fn()
vi.mock('./rosterVacancy', () => ({ resolveVacancy: (...args) => resolveVacancy(...args) }))
vi.mock('./supabase', () => ({ supabase: {} }))

import { applyLeaveCover, coverCandidatesByDate, COVER_CHOICES } from './leaveCover'

const shift = (n, date) => ({ entryId: `e-${n}`, date, rosterMonthId: 'rm', shiftCode: 'WD_12', entry: { id: `e-${n}` } })

describe('leaveCover', () => {
  beforeEach(() => resolveVacancy.mockReset().mockResolvedValue({}))

  it('offers the roster’s four choices and Decide later', () => {
    expect(COVER_CHOICES.map(c => c.value)).toEqual(['replace', 'advertise', 'open', 'none', 'later'])
  })

  it('offers only people free that day: not the doctor, not anyone rostered, on leave or inactive', () => {
    const out = coverCandidatesByDate({
      dates: ['2026-12-09', '2026-12-10'],
      excludeProfileId: 'me',
      people: [
        { id: 'me', name: 'Andrea', surname: 'Icely', role: 'doctor' },
        { id: 'a', name: 'Ann', surname: 'Landes', role: 'doctor' },
        { id: 'b', name: 'Ben', surname: 'Omar', role: 'doctor' },
        { id: 'c', name: 'Cy', surname: 'Mehl', role: 'locum' },
        { id: 'd', name: 'Dee', surname: 'Old', role: 'doctor', is_active: false },
      ],
      rostered: [{ date: '2026-12-09', profile_id: 'a' }],
      leave: [{ profile_id: 'b', date_from: '2026-12-10', date_to: '2026-12-12' }],
    })
    expect(out['2026-12-09'].map(c => c.label)).toEqual(['Ben Omar', 'Cy Mehl (locum)'])
    expect(out['2026-12-10'].map(c => c.label)).toEqual(['Ann Landes', 'Cy Mehl (locum)'])
    expect(out['2026-12-09'][1].kind).toBe('locum')
  })

  it('changes each shift through resolveVacancy with the captured leave linked, and skips Decide later', async () => {
    const result = await applyLeaveCover({
      shifts: [shift(1, '2026-12-09'), shift(2, '2026-12-10'), shift(3, '2026-12-11')],
      choices: { 'e-1': 'replace', 'e-2': 'later', 'e-3': 'advertise' },
      replacements: { 'e-1': { kind: 'doctor', id: 'a' } },
      leaveType: 'sick', leaveRequestId: 'lr-1', profileId: 'me', adminId: 'admin',
    })
    expect(result).toEqual({ changed: 2, failed: [] })
    expect(resolveVacancy).toHaveBeenCalledTimes(2)
    expect(resolveVacancy).toHaveBeenCalledWith(expect.objectContaining({
      vacancy: { entryId: 'e-1', date: '2026-12-09', shiftCode: 'WD_12', currentProfileId: 'me' },
      reason: 'sick', cover: 'replace', replacement: { kind: 'doctor', id: 'a' }, existingLeaveId: 'lr-1', adminId: 'admin',
    }))
    expect(resolveVacancy).toHaveBeenCalledWith(expect.objectContaining({ cover: 'advertise', replacement: null }))
  })

  it('files other leave types as "leave", and one failure does not stop the rest', async () => {
    resolveVacancy.mockRejectedValueOnce(new Error('No longer on this shift.'))
    const result = await applyLeaveCover({
      shifts: [shift(1, '2026-12-09'), shift(2, '2026-12-10')],
      choices: { 'e-1': 'none', 'e-2': 'open' },
      leaveType: 'annual', leaveRequestId: 'lr-1', profileId: 'me', adminId: 'admin',
    })
    expect(result).toEqual({ changed: 1, failed: [{ date: '2026-12-09', message: 'No longer on this shift.' }] })
    expect(resolveVacancy).toHaveBeenLastCalledWith(expect.objectContaining({ reason: 'leave', leaveType: 'annual', cover: 'open' }))
  })
})
