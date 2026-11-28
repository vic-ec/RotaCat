import { describe, it, expect } from 'vitest'
import { leaveStretchEnd } from './useAccountTarget'

describe('leaveStretchEnd', () => {
  it('is null when nothing covers today', () => {
    expect(leaveStretchEnd([{ date_from: '2026-12-01', date_to: '2026-12-05' }], '2026-11-28')).toBeNull()
  })
  it('runs on through back-to-back requests, and stops at a gap', () => {
    const reqs = [
      { date_from: '2026-11-25', date_to: '2026-11-30' },
      { date_from: '2026-12-01', date_to: '2026-12-04' },
      { date_from: '2026-12-08', date_to: '2026-12-09' },
    ]
    expect(leaveStretchEnd(reqs, '2026-11-28')).toBe('2026-12-04')
  })
})
