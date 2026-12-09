import { describe, it, expect, beforeEach } from 'vitest'
import { noteCodeSent, codeSentAt, hasRecentCode, resendWaitSeconds, forgetCodeSent } from './signupCode'

const T0 = 1_800_000_000_000

describe('signupCode', () => {
  beforeEach(() => localStorage.clear())

  it('remembers a send for that address only, whatever its case', () => {
    noteCodeSent('Lucy@Example.com', T0)
    expect(codeSentAt('lucy@example.com ', T0 + 1000)).toBe(T0)
    expect(codeSentAt('someone@else.com', T0 + 1000)).toBeNull()
  })

  it('counts a code as recent for ten minutes and forgets it after the hour it lasts', () => {
    noteCodeSent('lucy@example.com', T0)
    expect(hasRecentCode('lucy@example.com', T0 + 9 * 60_000)).toBe(true)
    expect(hasRecentCode('lucy@example.com', T0 + 11 * 60_000)).toBe(false)
    expect(codeSentAt('lucy@example.com', T0 + 61 * 60_000)).toBeNull()
  })

  it('counts down the minute before another code can be requested', () => {
    noteCodeSent('lucy@example.com', T0)
    expect(resendWaitSeconds('lucy@example.com', T0 + 18_500)).toBe(42)
    expect(resendWaitSeconds('lucy@example.com', T0 + 60_000)).toBe(0)
    forgetCodeSent()
    expect(resendWaitSeconds('lucy@example.com', T0 + 1000)).toBe(0)
  })
})
