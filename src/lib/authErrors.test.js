import { describe, it, expect } from 'vitest'
import { authErrorMessage, ALREADY_REGISTERED_MESSAGE } from './authErrors'

describe('authErrorMessage', () => {
  it('explains a wrong or expired code', () => {
    expect(authErrorMessage({ code: 'otp_expired', message: 'Token has expired or is invalid' }, 'code'))
      .toMatch(/newest email/)
    expect(authErrorMessage({ code: 'otp_expired' }, 'reset')).toMatch(/Request a new code/)
  })

  it('says how long to wait when Auth gives the seconds, and stays general when it does not', () => {
    expect(authErrorMessage({ code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 42 seconds.' }))
      .toBe('Please wait 42 seconds before asking for another email.')
    expect(authErrorMessage({ code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' }))
      .toMatch(/wait a few minutes/)
  })

  it('names an existing account, a failed security check and a dropped connection', () => {
    expect(authErrorMessage({ message: 'User already registered' })).toBe(ALREADY_REGISTERED_MESSAGE)
    expect(authErrorMessage({ code: 'captcha_failed', message: 'captcha protection: request disallowed (no captcha_token found)' }))
      .toBe('The security check did not complete. Please try again.')
    expect(authErrorMessage({ name: 'AuthRetryableFetchError', message: '{}' })).toMatch(/Check your connection/)
  })

  it('passes an unrecognised message through, and never shows an empty one', () => {
    expect(authErrorMessage({ message: 'Signups not allowed for this instance' })).toBe('Signups not allowed for this instance')
    expect(authErrorMessage({ message: '{}' })).toBe('Something went wrong. Please try again.')
    expect(authErrorMessage(null)).toBe('')
  })
})
