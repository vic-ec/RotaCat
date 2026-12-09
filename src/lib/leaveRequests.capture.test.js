import { describe, it, expect, vi, beforeEach } from 'vitest'
import { submitLeaveRequest, leaveYearStart } from './leaveRequests'

// An admin capturing leave on a doctor's behalf (submitLeaveRequest's
// capturedBy): approved on the spot, attributed to the admin, not gated by
// the checks that only fit a doctor asking in advance.
const { mockResponses, inserts, updates } = vi.hoisted(() => ({ mockResponses: {}, inserts: [], updates: [] }))
vi.mock('./supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: null, error: null }),
    from(table) {
      let method = null
      let payload = null
      const builder = {
        select() { if (!method) method = 'select'; return builder },
        insert(row) { method = 'insert'; payload = row; return builder },
        update(row) { method = 'update'; payload = row; return builder },
        eq() { return builder },
        gte() { return builder },
        lte() { return builder },
        single() { return builder },
        then(resolve, reject) {
          if (method === 'insert') inserts.push({ table, row: payload })
          if (method === 'update') updates.push({ table, row: payload })
          const result = mockResponses[`${table}:${method}`] || { data: [], error: null }
          return Promise.resolve(result).then(resolve, reject)
        },
      }
      return builder
    },
  },
}))

const SICK = {
  profileId: 'doctor-1', isAdmin: true, leaveType: 'sick', dateFrom: '2026-01-05', dateTo: '2026-01-06',
  annualLeaveDays: null, notes: 'Phoned in', isActive: true, scheduledActiveDate: null,
}

describe('submitLeaveRequest — admin capture', () => {
  beforeEach(() => {
    inserts.length = 0
    updates.length = 0
    for (const k of Object.keys(mockResponses)) delete mockResponses[k]
  })

  it('inserts the row approved, with the admin as reviewer and submitter, and notifies the doctor', async () => {
    const result = await submitLeaveRequest({ ...SICK, capturedBy: 'admin-1' })

    const leave = inserts.find(i => i.table === 'leave_requests').row
    expect(leave).toMatchObject({
      profile_id: 'doctor-1', leave_type: 'sick', status: 'approved', reviewed_by: 'admin-1', submitted_by: 'admin-1',
    })
    expect(leave.reviewed_at).toBeTruthy()
    const note = inserts.find(i => i.table === 'notifications').row
    expect(note).toMatchObject({ profile_id: 'doctor-1', type: 'leave_approved', title: 'Leave captured on your behalf' })
    expect(result).toMatchObject({ captured: true, rosterOverlapDates: [] })
  })

  it('a shift already on the roster does not block a capture, and is reported back', async () => {
    mockResponses['roster_entries:select'] = { data: [{ date: '2026-01-05' }], error: null }
    const result = await submitLeaveRequest({ ...SICK, capturedBy: 'admin-1' })
    expect(result.rosterOverlapDates).toEqual(['2026-01-05'])
    expect(inserts.some(i => i.table === 'leave_requests')).toBe(true)
  })

  it('the same roster shift still blocks a doctor filing other leave for themself', async () => {
    mockResponses['roster_entries:select'] = { data: [{ date: '2026-01-05' }], error: null }
    await expect(submitLeaveRequest({ ...SICK, leaveType: 'study' })).rejects.toThrow(/a shift already on the roster/)
    expect(inserts).toHaveLength(0)
  })

  it.each(['sick', 'family_responsibility', 'special_leave', 'paternity', 'maternity', 'injury_on_duty'])(
    'a doctor can file their own %s leave over a rostered shift, as a pending request', async leaveType => {
      mockResponses['roster_entries:select'] = { data: [{ date: '2026-01-05' }], error: null }
      await submitLeaveRequest({ ...SICK, leaveType })
      const leave = inserts.find(i => i.table === 'leave_requests').row
      expect(leave).toMatchObject({ profile_id: 'doctor-1', leave_type: leaveType })
      expect(leave.status).toBeUndefined()
      expect(inserts.some(i => i.table === 'roster_entries')).toBe(false)
    })

  it('the doctor\'s own existing leave still blocks a capture', async () => {
    mockResponses['leave_requests:select'] = { data: [{ date_from: '2026-01-06', date_to: '2026-01-08', status: 'approved' }], error: null }
    await expect(submitLeaveRequest({ ...SICK, capturedBy: 'admin-1' })).rejects.toThrow(/an existing leave request/)
    expect(inserts).toHaveLength(0)
  })

  it('an inactive doctor can have leave captured, but cannot file it themself', async () => {
    const inactive = { ...SICK, isActive: false }
    await expect(submitLeaveRequest(inactive)).rejects.toThrow(/marked inactive/)
    await submitLeaveRequest({ ...inactive, capturedBy: 'admin-1' })
    expect(inserts.some(i => i.table === 'leave_requests')).toBe(true)
  })

  it('a doctor\'s own request carries none of the capture fields', async () => {
    await submitLeaveRequest({ ...SICK, isAdmin: true })
    const leave = inserts.find(i => i.table === 'leave_requests').row
    expect(leave).not.toHaveProperty('status')
    expect(leave).not.toHaveProperty('submitted_by')
    expect(inserts.some(i => i.table === 'notifications')).toBe(false)
  })
})

describe('leaveYearStart', () => {
  it('is 1 January of the year today falls in', () => {
    expect(leaveYearStart('2026-11-21')).toBe('2026-01-01')
  })
})

// The requester changing their own pending request (editRequestId).
describe('submitLeaveRequest — editing a pending request', () => {
  beforeEach(() => {
    inserts.length = 0
    updates.length = 0
    for (const k of Object.keys(mockResponses)) delete mockResponses[k]
  })
  const EDIT = { ...SICK, leaveType: 'family_responsibility', isAdmin: false, editRequestId: 'req-1' }

  it('saves over the request rather than filing a new one, and leaves its status alone', async () => {
    mockResponses['leave_requests:update'] = { data: [{ id: 'req-1' }], error: null }
    const result = await submitLeaveRequest({ ...EDIT, leaveType: 'study', notes: 'New dates' })
    expect(inserts).toHaveLength(0)
    expect(updates).toHaveLength(1)
    expect(updates[0].row).toMatchObject({ leave_type: 'study', date_from: '2026-01-05', date_to: '2026-01-06', notes: 'New dates' })
    expect(updates[0].row).not.toHaveProperty('status')
    expect(updates[0].row.edited_at).toBeTruthy()
    expect(result).toMatchObject({ edited: true })
  })

  it('does not count the request being edited as overlapping itself, but other leave still blocks', async () => {
    mockResponses['leave_requests:update'] = { data: [{ id: 'req-1' }], error: null }
    mockResponses['leave_requests:select'] = { data: [{ id: 'req-1', date_from: '2026-01-05', date_to: '2026-01-06', status: 'pending' }], error: null }
    await submitLeaveRequest({ ...EDIT })
    expect(updates).toHaveLength(1)

    updates.length = 0
    mockResponses['leave_requests:select'] = { data: [{ id: 'req-2', date_from: '2026-01-06', date_to: '2026-01-08', status: 'approved' }], error: null }
    await expect(submitLeaveRequest({ ...EDIT })).rejects.toThrow(/an existing leave request/)
    expect(updates).toHaveLength(0)
  })

  it('is refused once the request is no longer pending', async () => {
    mockResponses['leave_requests:update'] = { data: [], error: null }
    await expect(submitLeaveRequest({ ...EDIT })).rejects.toThrow(/can no longer be edited/)
  })
})
