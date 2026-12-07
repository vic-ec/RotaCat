// Plain-language wording for the errors Supabase Auth returns on the
// registration, sign-in, confirmation-code and password-reset screens.
// Auth's own messages are written for developers ("Token has expired or is
// invalid", "email rate limit exceeded"); a doctor on a phone needs to know
// what to do next. Matched on the error `code` first, since the wording of
// `message` changes between Auth versions, with the message as a fallback.
//
// `context` picks the wording where one code means different things on
// different screens: 'code' (entering or requesting a confirmation code),
// 'signup', 'signin', 'reset'.

export const ALREADY_REGISTERED_CODE = 'already_registered'
export const ALREADY_REGISTERED_MESSAGE =
  'An account with this email already exists. Sign in instead, or use "Forgot password" if you do not remember your password.'

const GENERIC = 'Something went wrong. Please try again.'

// "For security purposes, you can only request this after 42 seconds."
export function secondsToWait(message) {
  const match = /after (\d+) seconds?/i.exec(message || '')
  return match ? Number(match[1]) : null
}

export function authErrorMessage(error, context = '') {
  if (!error) return ''
  const code = error.code || ''
  const message = typeof error.message === 'string' && error.message !== '{}' ? error.message : ''

  if (code === ALREADY_REGISTERED_CODE || code === 'user_already_exists' || code === 'email_exists' || /already registered/i.test(message)) {
    return ALREADY_REGISTERED_MESSAGE
  }

  if (code === 'otp_expired' || /token has expired or is invalid/i.test(message)) {
    return context === 'reset'
      ? 'This password reset has expired or was already used. Request a new code.'
      : 'That code is not right, or it has expired. Use the code from the newest email, or ask for a new one below.'
  }

  if (code === 'over_email_send_rate_limit' || /rate limit/i.test(message) || secondsToWait(message) !== null) {
    const seconds = secondsToWait(message)
    if (seconds !== null) return `Please wait ${seconds} second${seconds === 1 ? '' : 's'} before asking for another email.`
    return 'Too many emails have been requested. Please wait a few minutes and try again.'
  }

  if (code === 'over_request_rate_limit') {
    return 'Too many attempts. Please wait a few minutes and try again.'
  }

  if (code === 'captcha_failed' || /captcha/i.test(message)) {
    return 'The security check did not complete. Please try again.'
  }

  if (code === 'email_address_invalid' || /email address .* is invalid/i.test(message)) {
    return 'That email address was not accepted. Check it for typing mistakes.'
  }

  if (code === 'same_password') {
    return 'Choose a password that is different from your current one.'
  }

  // supabase-js reports a dropped connection as a "retryable fetch" error
  // with the browser's own wording (or none at all).
  if (error.name === 'AuthRetryableFetchError' || /failed to fetch|network|load failed/i.test(message)) {
    return 'Could not reach RotaCat. Check your connection and try again.'
  }

  return message || GENERIC
}
