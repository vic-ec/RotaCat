import { describe, it, expect } from 'vitest'
import { onCallDate, holderName, isConsultant } from './onCall'

describe('onCall', () => {
  // The call day runs 07:30 to 07:30 South African time (UTC+2).
  it('keeps the small hours on the previous call day', () => {
    expect(onCallDate(new Date('2026-12-02T05:29:00Z'))).toBe('2026-12-01') // 07:29 SAST
    expect(onCallDate(new Date('2026-12-02T05:30:00Z'))).toBe('2026-12-02') // 07:30 SAST
    expect(onCallDate(new Date('2026-12-01T22:30:00Z'))).toBe('2026-12-01') // 00:30 SAST on the 2nd
    expect(onCallDate(new Date('2026-12-02T21:00:00Z'))).toBe('2026-12-02') // 23:00 SAST
  })

  it('names the holder and spots a consultant', () => {
    expect(holderName({ name: 'Philip', surname: 'Cloete' })).toBe('Philip Cloete')
    expect(isConsultant({ category: 'Consultant' })).toBe(true)
    expect(isConsultant({ category: 'MO', is_admin: true })).toBe(false)
  })
})
